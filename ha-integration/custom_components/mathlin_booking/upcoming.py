"""Second, independent poll for heated bookings in the days ahead.

Kept apart from the today coordinator on purpose: a failure here must never
disturb today's occupancy, timers or heating events. A malformed row fails the
whole refresh, so consumers see "unavailable" and never a list that looks
complete but has lost a booking.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta
import logging
from typing import Any

import aiohttp

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .const import (
    API_PATH_UPCOMING,
    CONF_APPLICATION_PASSWORD,
    CONF_USERNAME,
    CONF_WEBSITE_URL,
    DOMAIN,
    UPCOMING_DAYS,
    UPCOMING_POLL_MINUTES,
)
from .heating_policy import normalise_heating_booking

_LOGGER = logging.getLogger(__name__)


def parse_upcoming(payload: object) -> list[dict[str, Any]]:
    """Return one row per interval, soonest first. Raise ValueError if unsure."""
    if not isinstance(payload, list):
        raise ValueError("unexpected payload")
    rows: list[dict[str, Any]] = []
    for item in payload:
        booking = normalise_heating_booking(item)
        if (
            not isinstance(booking, dict)
            or booking.get("heating_required") is not True
            or booking.get("integration_scope") != "booking_heating"
            or not isinstance(booking.get("space"), str)
            or not isinstance(booking.get("intervals"), list)
            or not booking["intervals"]
        ):
            raise ValueError("malformed heated booking")
        for interval in booking["intervals"]:
            if not isinstance(interval, dict):
                raise ValueError("malformed booking interval")
            start = _parse_instant(interval.get("start"))
            end = _parse_instant(interval.get("end"))
            if end <= start:
                raise ValueError("booking interval ends before it starts")
            rows.append(
                {
                    "ref": booking.get("ref"),
                    "space": booking["space"],
                    "start": start,
                    "end": end,
                }
            )
    rows.sort(key=lambda row: row["start"])
    return rows


def _parse_instant(value: object) -> datetime:
    if not isinstance(value, str):
        raise ValueError("missing booking time")
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        raise ValueError("booking time has no timezone")
    return parsed


class MathlinUpcomingCoordinator(DataUpdateCoordinator[list[dict[str, Any]]]):
    """Fetch approved bookings that need heating over the next UPCOMING_DAYS."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=f"{DOMAIN}_upcoming",
            update_interval=timedelta(minutes=UPCOMING_POLL_MINUTES),
        )
        self.entry = entry

    async def _async_update_data(self) -> list[dict[str, Any]]:
        username = self.entry.data.get(CONF_USERNAME)
        password = self.entry.data.get(CONF_APPLICATION_PASSWORD)
        if not username or not password:
            # The today coordinator owns the reauthentication prompt.
            raise UpdateFailed("WordPress credentials are required")
        try:
            async with async_get_clientsession(self.hass).get(
                self.entry.data[CONF_WEBSITE_URL] + API_PATH_UPCOMING,
                params={"days": str(UPCOMING_DAYS)},
                auth=aiohttp.BasicAuth(username, password),
                timeout=aiohttp.ClientTimeout(total=15),
            ) as response:
                if response.status != 200:
                    raise UpdateFailed(
                        f"Upcoming booking API returned HTTP {response.status}"
                    )
                return parse_upcoming(await response.json())
        except asyncio.TimeoutError as err:
            raise UpdateFailed("Upcoming booking API request timed out") from err
        except aiohttp.ClientError as err:
            raise UpdateFailed(
                f"Upcoming booking API request failed: {type(err).__name__}"
            ) from err
        except ValueError as err:
            raise UpdateFailed(f"Upcoming booking API: {err}") from err
