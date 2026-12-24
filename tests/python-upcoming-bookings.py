"""Run the look-ahead poll against synthetic responses. No network or HA."""
import asyncio
import importlib.util
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest


def module(name, **values):
    result = ModuleType(name); result.__dict__.update(values); sys.modules[name] = result
    return result


class Base:
    @classmethod
    def __class_getitem__(cls, item): return cls
    def __init__(self, hass, *args, **kwargs): self.hass = hass


class ClientError(Exception): pass


UpdateFailed = type('UpdateFailed', (Exception,), {})
state = {}


class Response:
    async def __aenter__(self):
        if state.get('raises'): raise state['raises']
        self.status = state.get('status', 200)
        return self
    async def __aexit__(self, *args): return False
    async def json(self): return state['payload']


class Session:
    def get(self, url, **kwargs):
        state.update(url=url, params=kwargs['params']); return Response()


module('homeassistant'); module('homeassistant.helpers')
module('aiohttp', BasicAuth=lambda *a: None, ClientTimeout=lambda **k: None, ClientError=ClientError)
module('homeassistant.config_entries', ConfigEntry=object)
module('homeassistant.core', HomeAssistant=object)
module('homeassistant.helpers.aiohttp_client', async_get_clientsession=lambda _: Session())
module('homeassistant.helpers.update_coordinator', DataUpdateCoordinator=Base, UpdateFailed=UpdateFailed)
module('upcoming_test').__path__ = []
root = Path(__file__).resolve().parents[1] / 'ha-integration/custom_components/mathlin_booking'
for name in ('const', 'heating_policy', 'upcoming'):
    spec = importlib.util.spec_from_file_location('upcoming_test.' + name, root / (name + '.py'))
    loaded = importlib.util.module_from_spec(spec); sys.modules[spec.name] = loaded; spec.loader.exec_module(loaded)
U = sys.modules['upcoming_test.upcoming']


def booking(ref='HIRE', **changes):
    return {'ref': ref, 'space': 'Main Scout Hall', 'heating_required': True, 'scout_use': False,
            'integration_scope': 'booking_heating', 'purpose': 'Private party',
            'intervals': [{'start': '2027-01-08T11:30:00+00:00', 'end': '2027-01-08T13:30:00+00:00'}], **changes}


class UpcomingTests(unittest.TestCase):
    def setUp(self):
        state.clear()

    def fetch(self, payload=None, credentials=True, **response):
        state.update(payload=payload, **response)
        data = {'website_url': 'https://synthetic.invalid'}
        if credentials: data.update(username='synthetic', application_password='not-a-real-secret')
        return asyncio.run(U.MathlinUpcomingCoordinator(None, SimpleNamespace(data=data))._async_update_data())

    def test_asks_for_fourteen_days_and_keeps_only_needed_fields(self):
        [row] = self.fetch([booking()])
        self.assertTrue(state['url'].endswith('/wp-json/mathlin/v1/bookings/upcoming'))
        self.assertEqual(state['params'], {'days': '14'})
        self.assertEqual(set(row), {'ref', 'space', 'start', 'end'})

    def test_no_heated_bookings_is_a_valid_answer(self):
        self.assertEqual(self.fetch([]), [])

    def test_multi_day_hire_gives_sorted_rows_and_venue_name_is_normalised(self):
        later = booking('LATER', space='Whole Centre', intervals=[
            {'start': '2027-01-11T10:00:00+00:00', 'end': '2027-01-11T12:00:00+00:00'},
            {'start': '2027-01-10T10:00:00+00:00', 'end': '2027-01-10T12:00:00+00:00'}])
        rows = self.fetch([later, booking()])
        self.assertEqual([r['start'].day for r in rows], [8, 10, 11])
        self.assertEqual(rows[1]['space'], 'Whole Headquarters')

    def test_any_doubtful_row_fails_the_whole_refresh(self):
        bad = [{'heating_required': False}, {'heating_required': 'yes'}, {'integration_scope': 'booking_occupancy'},
               {'intervals': []}, {'intervals': None}, {'space': None}, {'intervals': ['x']},
               {'intervals': [{'start': '2027-01-08T11:30:00', 'end': '2027-01-08T13:30:00'}]},
               {'intervals': [{'start': 'soon', 'end': 'later'}]},
               {'intervals': [{'start': '2027-01-08T13:30:00+00:00', 'end': '2027-01-08T11:30:00+00:00'}]}]
        for change in bad:
            with self.subTest(change), self.assertRaises(UpdateFailed):
                self.fetch([booking('GOOD'), booking('BAD', **change)])
        for payload in ({'code': 'error'}, None, ['x']):
            with self.subTest(payload), self.assertRaises(UpdateFailed): self.fetch(payload)

    def test_http_network_and_credential_failures_are_update_failures(self):
        for response in ({'status': 401}, {'status': 503}, {'raises': ClientError()}, {'raises': asyncio.TimeoutError()}):
            state.clear()
            with self.subTest(response), self.assertRaises(UpdateFailed): self.fetch([], **response)
        state.clear()
        with self.assertRaises(UpdateFailed): self.fetch([], credentials=False)


if __name__ == '__main__': unittest.main()
