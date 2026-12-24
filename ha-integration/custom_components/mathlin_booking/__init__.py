"""Mathlin Booking System – Home Assistant Integration."""
from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import DOMAIN, PLATFORMS
from .coordinator import MathlinCoordinator
from .upcoming import MathlinUpcomingCoordinator


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up Mathlin Booking from a config entry."""
    coordinator = MathlinCoordinator(hass, entry)
    await coordinator.async_config_entry_first_refresh()

    # A failed look-ahead only makes its own sensor unavailable; it must not
    # stop today's bookings from loading, so this is not a first_refresh.
    coordinator.upcoming = MathlinUpcomingCoordinator(hass, entry)
    await coordinator.upcoming.async_refresh()

    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = coordinator

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    coordinator.schedule_midnight_poll()

    entry.async_on_unload(entry.add_update_listener(async_reload_entry))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a config entry."""
    coordinator: MathlinCoordinator = hass.data[DOMAIN][entry.entry_id]
    coordinator.cancel_all_timers()

    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unload_ok:
        hass.data[DOMAIN].pop(entry.entry_id)
    return unload_ok


async def async_reload_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Reload config entry when options change."""
    await hass.config_entries.async_reload(entry.entry_id)
