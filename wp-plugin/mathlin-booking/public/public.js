/* NM Scouts Booking – Public JS */
// Viewing a date is always allowed; booking eligibility is a separate rule.
window.NMSCalendarCanBook = function(date, settings) {
    var now = new Date();
    var today = settings.today || now.getFullYear() + '-' + ('0' + (now.getMonth() + 1)).slice(-2) + '-' + ('0' + now.getDate()).slice(-2);
    var blocks = (settings.blocked_dates || {})[date] || [];
    return settings.calendar_mode !== 'readonly' && date >= today &&
        date >= (settings.min_date || today) && blocks.indexOf('__all__') === -1;
};
window.NMSAdditionalCharges = function(charges) {
    var $ = jQuery, root = $('<div>');
    if (!Array.isArray(charges) || !charges.length) return root;
    root.append($('<h3>').text('Additional charges — separate from hire'));
    charges.forEach(function(charge) {
        var card = $('<section>').addClass('nms-form-section');
        card.append($('<h4>').text(charge.invoice_ref + ' — ' + (charge.status === 'credited' ? 'Cancelled / fully credited' : charge.status.replace('_',' '))));
        card.append($('<p>').text(charge.description));
        if (charge.status === 'credited') card.append($('<p>').text('Charge cancelled. Nothing to pay. Your original hire remains unchanged.'));
        card.append($('<p>').text('Total ' + charge.total + ' · Balance ' + charge.balance + (charge.status === 'credited' ? '' : ' · Due ' + charge.due_date)));
        if (charge.payment_under_review) card.append($('<p>').text('Your payment is being checked. Please do not pay again while we review it.'));
        (charge.documents || []).forEach(function(doc) {
            card.append($('<p>').append($('<a>').attr('href', doc.pdf_url).text('Download ' + doc.type.replace('_', ' ') + ' ' + doc.reference)));
        });
        if (charge.payment_url && !charge.payment_under_review) card.append($('<a>').attr('href', charge.payment_url).addClass('nms-btn').text('Pay additional charge'));
        root.append(card);
    });
    return root;
};
jQuery(function ($) {

    // ── Calendar ───────────────────────────────────────────────────────────────
    var calendarToday = NMS.today ? new Date(NMS.today + 'T00:00:00') : new Date();
    var calYear  = calendarToday.getFullYear();
    var calMonth = calendarToday.getMonth() + 1; // 1-based
    var calData  = {};

    var MONTHS = ['January','February','March','April','May','June',
                  'July','August','September','October','November','December'];

    function loadCalendar(year, month) {
        // QA-009: Show loading state
        $('#nms-cal-days').css('opacity', '0.4');

        // Load both booking counts AND blocked dates for this month
        $.post(NMS.ajax_url, {
            action: 'mbs_get_calendar',
            nonce:  NMS.nonce,
            year:   year,
            month:  month
        }, function (res) {
            if (res.success) {
                calData = res.data;
            }
            // Also fetch blocked dates for this month
            $.post(NMS.ajax_url, {
                action: 'mbs_get_blocked_dates',
                nonce:  NMS.nonce,
                year:   year,
                month:  month
            }, function (bres) {
                $('#nms-cal-days').css('opacity', '1');
                if (bres.success && bres.data) {
                    // Merge new blocked dates into NMS.blocked_dates
                    for (var dateKey in bres.data) {
                        NMS.blocked_dates[dateKey] = bres.data[dateKey];
                    }
                }
                renderCalendar(year, month);
            });
        });
    }

    function renderCalendar(year, month) {
        $('#nms-cal-month-label').text(MONTHS[month - 1] + ' ' + year);

        var today    = new Date(calendarToday.getTime());
        today.setHours(0,0,0,0);
        var firstDay = new Date(year, month - 1, 1);
        var lastDay  = new Date(year, month, 0);
        var startDow = firstDay.getDay(); // 0=Sun
        startDow = startDow === 0 ? 6 : startDow - 1; // Mon=0

        var $grid = $('#nms-cal-days').empty();

        // Blank cells before first day
        for (var i = 0; i < startDow; i++) {
            $grid.append('<div class="nms-cal-day nms-other-month"></div>');
        }

        for (var d = 1; d <= lastDay.getDate(); d++) {
            var dateStr  = year + '-' + pad(month) + '-' + pad(d);
            var count    = calData[dateStr] || 0;
            var thisDate = new Date(year, month - 1, d);
            var classes  = ['nms-cal-day'];

            if (thisDate.getTime() === today.getTime()) classes.push('nms-today');
            if (thisDate < today) classes.push('nms-past');
            if (count > 0) classes.push('nms-has-bookings');
            if (count >= 3) classes.push('nms-fully-booked');

            // Grey out dates within the minimum notice period (too soon to book)
            var minDate = NMS.min_date ? new Date(NMS.min_date + 'T00:00:00') : today;
            var tooSoon = thisDate >= today && thisDate < minDate;
            if (tooSoon && NMS.calendar_mode !== 'readonly') classes.push('nms-beyond-limit');

            // Check if date is blocked (all spaces or partial)
            var isBlocked = false;
            var isPartiallyBlocked = false;
            if (NMS.blocked_dates && NMS.blocked_dates[dateStr]) {
                var blocks = NMS.blocked_dates[dateStr];
                for (var bi = 0; bi < blocks.length; bi++) {
                    if (blocks[bi] === '__all__') { isBlocked = true; break; }
                }
                if (!isBlocked && blocks.length > 0) {
                    isPartiallyBlocked = true;
                }
            }
            if (isBlocked) classes.push('nms-blocked');
            if (isPartiallyBlocked) classes.push('nms-partially-blocked');

            var $cell = $('<div>')
                .addClass(classes.join(' ') + ' nms-viewable-date')
                .attr('data-date', dateStr)
                .attr('role', 'button')
                .attr('tabindex', '0')
                .attr('aria-label', formatDate(dateStr) + ' — view bookings' + (isBlocked ? ', unavailable for new bookings' : ''));

            // Day number
            var $num = $('<span class="nms-cal-day-num">').text(d);
            $cell.append($num);

            // Show blocked label
            if (isBlocked) {
                $cell.append('<span class="nms-blocked-label">Unavailable</span>');
            } else if (isPartiallyBlocked) {
                $cell.append('<span class="nms-partial-label">Limited</span>');
            }

            $cell.on('click', function () {
                    var ds = $(this).data('date');
                    $('.nms-cal-day').removeClass('nms-selected');
                    $(this).addClass('nms-selected');
                    showDayInfo(ds);
                }).on('keydown', function (event) {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        $(this).trigger('click');
                    }
                });
            $grid.append($cell);
        }
    }

    function showDayInfo(dateStr) {
        var $sidebar = $('#nms-cal-sidebar');
        var label    = formatDate(dateStr);
        $sidebar.html('<h4>' + label + '</h4><p class="nms-muted">Loading…</p>');

        // Check for blocked spaces on this date
        var blockedSpaces = [];
        if (NMS.blocked_dates && NMS.blocked_dates[dateStr]) {
            blockedSpaces = NMS.blocked_dates[dateStr];
        }

        $.post(NMS.ajax_url, {
            action: 'mbs_get_day',
            nonce:  NMS.nonce,
            date:   dateStr
        }, function (res) {
            if (!res.success) return;
            var bookings = res.data;
            var html = '<h4>' + label + '</h4>';

            // Show blocked notice
            if (blockedSpaces.length > 0) {
                var allBlocked = blockedSpaces.indexOf('__all__') !== -1;
                if (allBlocked) {
                    html += '<div class="nms-alert nms-alert-error" style="margin-bottom:1rem;padding:0.75rem 1rem;font-size:0.85rem;">🚫 <strong>Unavailable</strong> — All spaces are blocked on this date.</div>';
                } else {
                    html += '<div class="nms-alert nms-alert-error" style="margin-bottom:1rem;padding:0.75rem 1rem;font-size:0.85rem;">🚫 <strong>Partially unavailable</strong> — ' + escHtml(blockedSpaces.join(', ')) + ' blocked on this date.</div>';
                }
            }

            if (bookings.length === 0) {
                if (NMS.calendar_mode === 'readonly') {
                    html += '<p class="nms-muted" style="margin-bottom:1rem">No events scheduled for this date.</p>';
                } else {
                    html += '<p class="nms-muted" style="margin-bottom:1rem">No bookings on this day.</p>';
                }
            } else {
                bookings.forEach(function (b) {
                    var time = b.all_day ? 'All day' : (b.start_time + ' – ' + b.end_time);
                    html += '<div class="nms-day-booking">' +
                            '<div class="nms-day-booking-space">' + escHtml(b.space) + '</div>' +
                            '<div class="nms-day-booking-time">' + escHtml(time) + '</div>';
                    if (b.is_public && b.purpose) {
                        html += '<div style="font-size:0.8rem;color:#1a1a2e;margin-top:2px;">' + escHtml(b.purpose) + '</div>';
                        if (b.name) html += '<div style="font-size:0.75rem;color:#6b7280;">' + escHtml(b.name) + '</div>';
                    }
                    html += '</div>';
                });
            }

            // Only show the "Book this date" button in booking mode
            if (window.NMSCalendarCanBook(dateStr, NMS)) {
                html += '<button class="nms-btn nms-btn-primary nms-btn-sm nms-prefill-date" data-date="' + dateStr + '">+ Book this date</button>';
            } else if (NMS.calendar_mode !== 'readonly' && blockedSpaces.indexOf('__all__') === -1) {
                html += '<p class="nms-muted">Bookings can be viewed for this date, but new requests must meet the minimum booking notice.</p>';
            }
            $sidebar.html(html);

            // If sidebar shows bookings but calendar dot is missing, refresh calendar
            if (bookings.length > 0 && !calData[dateStr]) {
                loadCalendar(calYear, calMonth);
            }
        });
    }

    // Prefill date in form when clicking calendar button
    $(document).on('click', '.nms-prefill-date', function () {
        var date = $(this).data('date');
        if (!window.NMSCalendarCanBook(date, NMS)) return;
        $('#nms-date').val(date);
        var $form = $('#nms-form-section');
        if ($form.length) {
            $('html, body').animate({ scrollTop: $form.offset().top - 80 }, 400);
        }
    });

    $('#nms-cal-prev').on('click', function () {
        calMonth--;
        if (calMonth < 1) { calMonth = 12; calYear--; }
        loadCalendar(calYear, calMonth);
    });
    $('#nms-cal-next').on('click', function () {
        calMonth++;
        if (calMonth > 12) { calMonth = 1; calYear++; }
        loadCalendar(calYear, calMonth);
    });

    // Init calendar
    if ($('#nms-cal-days').length) {
        loadCalendar(calYear, calMonth);
    }

    // ── Apply minimum notice period to date picker ─────────────────────────────
    if (NMS.min_date) {
        $('#nms-date').attr('min', NMS.min_date);
        var days = NMS.min_notice_days;
        var hint = days === 0 ? 'Same-day bookings are allowed.' :
                   days === 1 ? 'Bookings must be made at least 1 day in advance.' :
                                'Bookings must be made at least ' + days + ' days in advance.';
        $('#nms-date-hint').text(hint);
    }

    // ── Cost preview ───────────────────────────────────────────────────────────
    function updateCost() {
        var space   = $('#nms-space').val();
        var start   = $('#nms-start').val();
        var end     = $('#nms-end').val();
        var kitchen = $('#nms-kitchen').val() === '1';
        var allDay  = $('#nms-allday').val() === '1';
        var spaces  = NMS.spaces || {};
        var info    = spaces[space];

        var spaceCost  = 0;
        var spaceLabel = 'Space hire';

        // Get pricing tier and multiplier
        var tier = NMS.pricing_tier || 'standard';
        var tiers = NMS.pricing_tiers || {};
        var multiplier = (tiers[tier] && tiers[tier].multiplier) ? parseFloat(tiers[tier].multiplier) : 1.0;

        // Calculate number of days
        var dateFrom = $('#nms-date').val();
        var dateTo   = $('#nms-date-end').val() || dateFrom;
        var numDays  = 1;
        if (dateFrom && dateTo) {
            var diff = (new Date(dateTo + 'T00:00:00') - new Date(dateFrom + 'T00:00:00')) / 86400000;
            numDays = Math.max(1, Math.round(diff) + 1);
        }

        if (info) {
            // Check for tier-specific rates first, then apply multiplier to standard rate
            var rateHourlyKey = 'rate_hourly_' + tier;
            var rateDailyKey  = 'rate_daily_' + tier;
            var rateHourly = (info[rateHourlyKey] && parseFloat(info[rateHourlyKey]) > 0)
                ? parseFloat(info[rateHourlyKey])
                : (parseFloat(info.rate_hourly || info.rate || 0) * multiplier);
            var rateDaily = (info[rateDailyKey] && parseFloat(info[rateDailyKey]) > 0)
                ? parseFloat(info[rateDailyKey])
                : (parseFloat(info.rate_daily || 0) * multiplier);

            if (allDay) {
                spaceCost  = rateDaily * numDays;
                spaceLabel = space + ' (' + numDays + ' day' + (numDays !== 1 ? 's' : '') + ' × £' + rateDaily.toFixed(0) + ')';
            } else if (start && end) {
                var mins = timeToMins(end) - timeToMins(start);
                // QA-001: Handle bookings spanning midnight
                var isOvernight = (mins <= 0);
                if (isOvernight) mins += 1440; // add 24 hours in minutes
                var hrs  = Math.ceil(Math.max(0, mins / 60));
                // QA-003: Multi-day hourly bookings multiply by number of days
                // But overnight + 2-day span = single continuous block, not 2 days
                var effectiveDays = numDays;
                if (isOvernight && numDays === 2) effectiveDays = 1;
                spaceCost  = hrs * rateHourly * effectiveDays;
                spaceLabel = space + (hrs > 0 ? ' (' + hrs + ' hr' + (hrs !== 1 ? 's' : '') + ' × £' + rateHourly.toFixed(2) + (effectiveDays > 1 ? ' × ' + effectiveDays + ' days' : '') + ')' : '');
            }
        }

        var kitchenPrice = parseFloat(NMS.kitchen_price);
        if (isNaN(kitchenPrice)) kitchenPrice = 10;
        var tieredKitchenPrice = Math.round(kitchenPrice * multiplier * 100) / 100;
        var singleTotal = spaceCost + (kitchen ? tieredKitchenPrice : 0);

        // Check for Scout Use (free booking)
        var isScoutUse = $('#nms-scout-use').val() === '1';
        if (isScoutUse) {
            spaceCost = 0;
            singleTotal = 0;
            spaceLabel = space + ' (Scout Use — no charge)';
        }

        // Calculate recurring total
        var isRecurring = $('#nms-recurring').val() !== 'none';
        var repeatUntil = $('#nms-repeat-until').val();
        var numWeeks = 1;

        if (isRecurring && dateFrom && repeatUntil) {
            numWeeks = recurrenceDates(dateFrom, repeatUntil, $('#nms-recurring').val()).length;
        }

        var grandTotal = singleTotal * numWeeks;

        $('#nms-cost-space-label').text(spaceLabel);
        $('#nms-cost-space-val').text('£' + total2dp(isScoutUse ? 0 : spaceCost));
        $('#nms-cost-kitchen-row').toggle(kitchen && !isScoutUse);
        if (kitchen && !isScoutUse) {
            $('#nms-cost-kitchen-row').find('span').last().text('£' + total2dp(tieredKitchenPrice));
        }

        // Show tier label if not standard
        if (tier !== 'standard' && tiers[tier] && !isScoutUse) {
            $('#nms-cost-tier-row').show().find('span').first().text('Pricing: ' + tiers[tier].label);
        } else {
            $('#nms-cost-tier-row').hide();
        }

        // Show deposit info if applicable
        var depositSettings = NMS.deposit_settings || {};
        if (!isRecurring && depositSettings.enabled && !isScoutUse && grandTotal > 0 && dateFrom) {
            var daysUntil = (new Date(dateFrom + 'T00:00:00') - new Date()) / 86400000;
            if (daysUntil > (depositSettings.balance_days || 7)) {
                var depositAmt = Math.round(grandTotal * (depositSettings.percentage || 25) / 100 * 100) / 100;
                $('#nms-cost-deposit-row').show().find('span').last().text('£' + total2dp(depositAmt) + ' deposit due now');
            } else {
                $('#nms-cost-deposit-row').hide();
            }
        } else {
            $('#nms-cost-deposit-row').hide();
        }

        // Recurring requests show an estimate, never an annual deposit or an
        // amount payable at submission. Server-side availability can omit
        // dates before the request is recorded.
        if (isRecurring) {
            $('.nms-recurring-cost-row').show();
            $('#nms-cost-one-off-total-row').hide();
            $('#nms-cost-recurring-unit').text('£' + total2dp(singleTotal));
            $('#nms-cost-recurring-count').text(numWeeks);
            $('#nms-cost-recurring-estimate').text('£' + total2dp(grandTotal));
            $('#nms-cost-recurring-due').text('£0.00');
            $('#nms-cost-note').text('* Estimate only. Unavailable dates will be omitted, and nothing is due when you submit the request.');
        } else {
            $('.nms-recurring-cost-row').hide();
            $('#nms-cost-one-off-total-row').show().find('span').last().text('£' + total2dp(singleTotal));
            $('#nms-cost-note').text('* Final invoice issued upon confirmation by our booking team.');
        }

        // Toggle time fields based on all-day selection
        var hideTime = allDay;
        $('#nms-time-row').css({ opacity: hideTime ? 0.4 : 1, pointerEvents: hideTime ? 'none' : 'auto' });
        $('#nms-start, #nms-end').prop('required', !hideTime);
        // Clear error state on time fields when switching to full day
        if (hideTime) {
            $('#nms-start, #nms-end').removeClass('nms-field-error');
        }
    }

    $('#nms-space, #nms-start, #nms-end, #nms-kitchen, #nms-allday, #nms-date, #nms-date-end, #nms-recurring, #nms-repeat-until, #nms-scout-use').on('change', updateCost);
    function updateAttendanceCapacity() {
        var value = $('#nms-space').val() || '', capacities = [];
        var spaces = NMS.spaces || {};
        var names = spaces[value] ? [value] : value.split(' + ');
        names.forEach(function(name) { if (spaces[name] && Number(spaces[name].capacity) > 0) capacities.push(Number(NMS.spaces[name].capacity)); });
        var input = document.getElementById('nms-attendees');
        if (input) { if (capacities.length) input.max = Math.min.apply(null, capacities); else input.removeAttribute('max'); }
    }
    $('#nms-space').on('change', updateAttendanceCapacity);
    updateAttendanceCapacity();

    // ── Minimum booking duration (frontend UX) ──────────────────────────────────
    // Mirrors MBS_Bookings::calculate_duration_hours()/validate_min_duration().
    // Returns { ok: bool, hours: number, message: string }.
    function checkMinDuration() {
        var minHours = parseFloat(NMS.min_duration_hours) || 0;
        var allDay   = $('#nms-allday').val() === '1';
        var isScout  = $('#nms-scout-use').val() === '1';
        var start    = $('#nms-start').val();
        var end      = $('#nms-end').val();

        // Feature off, all-day, scout use, or times not yet chosen: nothing to enforce.
        if (minHours <= 0 || allDay || isScout || !start || !end) {
            return { ok: true, hours: 0, message: '' };
        }

        var mins = timeToMins(end) - timeToMins(start);
        var isOvernight = (mins <= 0);
        if (isOvernight) mins += 1440; // span midnight → add 24h

        // Multi-day hourly: mirror the effective-days rule from updateCost().
        var dateFrom = $('#nms-date').val();
        var dateTo   = $('#nms-date-end').val() || dateFrom;
        var numDays  = 1;
        if (dateFrom && dateTo) {
            var diff = (new Date(dateTo + 'T00:00:00') - new Date(dateFrom + 'T00:00:00')) / 86400000;
            numDays = Math.max(1, Math.round(diff) + 1);
        }
        var effectiveDays = numDays;
        if (isOvernight && numDays === 2) effectiveDays = 1;

        var hours = (mins / 60) * effectiveDays;
        // Epsilon guard so an exactly-minimum booking isn't rejected by rounding.
        var ok = (hours + 0.0001 >= minHours);

        var minLabel = (Math.floor(minHours) === minHours)
            ? String(minHours)
            : String(minHours);
        var hourWord = (minHours === 1) ? 'hour' : 'hours';

        return {
            ok: ok,
            hours: hours,
            message: ok ? '' : ('Bookings must be at least ' + minLabel + ' ' + hourWord + ' long. Please extend your end time.')
        };
    }

    // Live UX: constrain the end-time input and show inline feedback whenever
    // the start/end/day fields change.
    function enforceMinDurationUI() {
        var minHours = parseFloat(NMS.min_duration_hours) || 0;
        var $hint = $('#nms-duration-hint');
        var $end  = $('#nms-end');

        if (minHours <= 0 || $('#nms-allday').val() === '1' || $('#nms-scout-use').val() === '1') {
            $hint.hide();
            $end.removeClass('nms-field-error');
            return;
        }

        var start = $('#nms-start').val();
        if (start) {
            // Suggest the earliest valid end time (start + minimum) as the input's min.
            var minEndMins = timeToMins(start) + Math.round(minHours * 60);
            if (minEndMins < 1440) {
                $end.attr('min', pad(Math.floor(minEndMins / 60)) + ':' + pad(minEndMins % 60));
            } else {
                // Minimum pushes into the next day (overnight) — can't express as
                // a same-day input min, so leave it unset and rely on validation.
                $end.removeAttr('min');
            }
        }

        var res = checkMinDuration();
        if (!res.ok) {
            $end.addClass('nms-field-error');
            $hint.text('⚠️ ' + res.message).css('color', '#e74c3c').show();
        } else {
            $end.removeClass('nms-field-error');
            if (minHours > 0 && start && $('#nms-end').val()) {
                var word = (minHours === 1) ? 'hour' : 'hours';
                $hint.text('Minimum booking is ' + minHours + ' ' + word + '.').css('color', '#6b7280').show();
            } else {
                $hint.hide();
            }
        }
    }

    $('#nms-start, #nms-end, #nms-allday, #nms-scout-use, #nms-date, #nms-date-end').on('change', enforceMinDurationUI);

    // ── Recurring booking toggle ───────────────────────────────────────────────
    // Auto-select Scout Use for Scout Volunteers
    if (NMS.is_scout_volunteer) {
        $('#nms-scout-use').val('1').trigger('change');
    }

    function formatLocalDate(date) {
        var year = date.getFullYear();
        var month = String(date.getMonth() + 1).padStart(2, '0');
        var day = String(date.getDate()).padStart(2, '0');
        return year + '-' + month + '-' + day;
    }

    // UTC here represents calendar dates only, avoiding BST/GMT count drift.
    function recurrenceDates(startValue, untilValue, pattern) {
        var start = new Date(startValue + 'T00:00:00Z');
        var until = new Date(untilValue + 'T00:00:00Z');
        if (isNaN(start.getTime()) || isNaN(until.getTime()) || until < start) return [];
        var dates = [];
        function add(date) {
            if (date >= start && date <= until) dates.push(date.toISOString().slice(0, 10));
        }
        if (pattern === 'selected') {
            dates = [startValue].concat($('#nms-selected-dates').val().split(/[\s,]+/).filter(Boolean));
            return Array.from(new Set(dates)).filter(function (date) { return date >= startValue && date <= untilValue; }).sort();
        }
        if (pattern === 'monthly_date' || pattern === 'monthly_weekday') {
            var month = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
            var ordinal = Math.ceil(start.getUTCDate() / 7);
            while (month <= until) {
                var day = pattern === 'monthly_date' ? start.getUTCDate()
                    : 1 + (start.getUTCDay() - month.getUTCDay() + 7) % 7 + 7 * (ordinal - 1);
                var date = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), day));
                if (date.getUTCMonth() === month.getUTCMonth()) add(date);
                month.setUTCMonth(month.getUTCMonth() + 1);
            }
        } else {
            var step = pattern === 'daily' ? 1 : pattern === 'fortnightly' ? 14 : 7;
            for (var current = new Date(start); current <= until && dates.length < 367; current.setUTCDate(current.getUTCDate() + step)) add(current);
        }
        return dates;
    }

    function updateRecurrenceDateLimits() {
        var startValue = $('#nms-date').val();
        var $until = $('#nms-repeat-until');
        if (!startValue) {
            $until.removeAttr('min max');
            return;
        }

        var parts = startValue.split('-').map(Number);
        var maximum = new Date(parts[0], parts[1] - 1, parts[2]);
        maximum.setFullYear(maximum.getFullYear() + 1);
        $until.attr('min', startValue).attr('max', formatLocalDate(maximum));

        var selected = $until.val();
        if (selected && (selected < startValue || selected > formatLocalDate(maximum))) {
            $until.val('');
        }
    }

    $('#nms-recurring').on('change', function () {
        var pattern = $(this).val();
        var isRecurring = pattern !== 'none';
        $('#nms-repeat-until-group').toggle(isRecurring);
        $('#nms-repeat-until').prop('required', isRecurring);
        $('#nms-selected-dates-group').toggle(pattern === 'selected');
        if (!isRecurring) {
            $('#nms-repeat-until').val('');
        } else {
            var hint = 'Repeat for up to one calendar year. Dates with conflicts will be skipped.';
            if (pattern === 'monthly_date') hint += ' Months without the selected date are skipped (for example, 31 February).';
            if (pattern === 'monthly_weekday') hint += ' Uses the start date’s weekday and week number (for example, second Monday). Months without a fifth occurrence are skipped.';
            if (pattern === 'selected') hint = 'Choose the exact dates between the start and repeat-until dates. Dates with conflicts will be skipped.';
            $('#nms-repeat-hint').text(hint);
            updateRecurrenceDateLimits();
        }
        updateCost();
    });
    $('#nms-date').on('change', updateRecurrenceDateLimits);
    $('#nms-selected-dates').on('input change', updateCost);
    $('#nms-add-date-btn').on('click', function () {
        var date = $('#nms-add-date').val();
        if (!date) return;
        var values = $('#nms-selected-dates').val().split(/[\s,]+/).filter(Boolean);
        values.push(date);
        $('#nms-selected-dates').val(Array.from(new Set(values)).sort().join('\n')).trigger('change');
    });

    // When switching to full day, also hide the error message if it was about time fields
    $('#nms-allday').on('change', function () {
        if ($(this).val() === '1') {
            $('#nms-start, #nms-end').removeClass('nms-field-error').val('');
            if ($('.nms-field-error').length === 0) {
                $('#nms-error-msg').hide();
            }
        }
        updateCost();
    });

    // Sync end date min with start date + QA-008: check blocked dates on input
    $('#nms-date').on('change', function() {
        var val = $(this).val();
        if (val) {
            $('#nms-date-end').attr('min', val);
            if ($('#nms-date-end').val() && $('#nms-date-end').val() < val) {
                $('#nms-date-end').val(val);
            }
            // QA-008: Warn if date is blocked
            if (NMS.blocked_dates && NMS.blocked_dates[val]) {
                var blocks = NMS.blocked_dates[val];
                var allBlocked = blocks.indexOf('__all__') !== -1;
                var msg = allBlocked ? 'This date is unavailable for booking.' : 'Some spaces are unavailable on this date.';
                $('#nms-date-hint').text('⚠️ ' + msg).css('color', '#e74c3c');
            } else {
                // Reset to normal hint
                var days = NMS.min_notice_days;
                var hint = days === 0 ? 'Same-day bookings are allowed.' :
                           days === 1 ? 'Bookings must be made at least 1 day in advance.' :
                                        'Bookings must be made at least ' + days + ' days in advance.';
                $('#nms-date-hint').text(hint).css('color', '#6b7280');
            }
        }
        updateCost();
    });

    // ── Booking form submit ────────────────────────────────────────────────────
    $('#nms-booking-form').on('submit', function (e) {
        e.preventDefault();
        var $form = $(this);
        var $btn  = $('#nms-submit-btn');
        var $err  = $('#nms-error-msg');
        var $ok   = $('#nms-success-msg');

        $err.hide(); $ok.hide();

        // Client-side validation
        var valid = true;
        $form.find('[required]').each(function () {
            if (!$(this).val().trim()) {
                $(this).addClass('nms-field-error');
                valid = false;
            } else {
                $(this).removeClass('nms-field-error');
            }
        });
        if (!valid) {
            $err.text('Please fill in all required fields.').show();
            return;
        }

        // Minimum booking duration guard — catches anyone who bypasses the UI
        // constraints before we make the AJAX round-trip. The backend
        // (MBS_Bookings::validate_min_duration) is still the authority.
        var durRes = checkMinDuration();
        if (!durRes.ok) {
            $('#nms-end').addClass('nms-field-error');
            $err.text(durRes.message).show();
            return;
        }

        $btn.prop('disabled', true).text('Submitting…');

        // UX-004: Confirm before submitting recurring bookings
        var recurrencePattern = $('#nms-recurring').val();
        if (recurrencePattern !== 'none' && $('#nms-repeat-until').val()) {
            var dateFrom = $('#nms-date').val();
            var dateTo = $('#nms-date-end').val() || dateFrom;
            var repeatUntil = $('#nms-repeat-until').val();
            if (dateFrom && repeatUntil) {
                if (dateTo !== dateFrom) {
                    $('#nms-date-end').addClass('nms-field-error');
                    $err.text('Recurring requests must be for a single-day booking. Please submit multi-day hires separately.').show();
                    $btn.prop('disabled', false).text('Submit Booking Request');
                    return;
                }
                var dates = recurrenceDates(dateFrom, repeatUntil, recurrencePattern);
                if (!confirm('You are about to request ' + dates.length + ' bookings on these dates:\n' + dates.join(', ') + '\n\nDates with conflicts will be skipped. Continue?')) {
                    $btn.prop('disabled', false).text('Submit Booking Request');
                    return;
                }
            }
        }

        var data = $form.serializeArray();
        data.push({ name: 'action', value: 'mbs_submit_booking' });
        var fingerprint = JSON.stringify(data);
        if (NMS._submissionFingerprint !== fingerprint) {
            NMS._submissionFingerprint = fingerprint;
            NMS._submissionKey = window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2);
        }
        data.push({name:'submission_key',value:NMS._submissionKey});

        // Store form data for quick account creation
        NMS._lastBookingData = {};
        data.forEach(function(item) { NMS._lastBookingData[item.name] = item.value; });

        $.post(NMS.ajax_url, data, function (res) {
            $btn.prop('disabled', false).text('Submit Booking Request');
            if (res.success) {
                $ok.empty().append($('<p style="margin:0;">').text((res.data && res.data.message) || 'Your booking request has been submitted!'));

                // Show account creation prompt if not logged in
                if (!NMS.is_logged_in) {
                    var bookerEmail = (NMS._lastBookingData && NMS._lastBookingData.email) || '';
                    var $prompt = $('<div id="nms-create-account-prompt" style="margin-top:16px;padding:16px;background:#f5f0ff;border-radius:8px;border:1px solid #e0d0f0;">');

                    if (bookerEmail && res.data.account_exists) {
                        var safePortalUrl = (typeof NMS.portal_url === 'string' && (/^https?:\/\//i.test(NMS.portal_url) || NMS.portal_url.charAt(0) === '/')) ? NMS.portal_url : '#';
                        $prompt
                            .append($('<p style="margin:0 0 8px;font-weight:700;color:#7413DC;">').text('📋 Track your bookings'))
                            .append($('<p style="margin:0 0 12px;font-size:0.85rem;color:#6b7280;">').text('You already have an account. Log in to view all your bookings, invoices, and make future bookings faster.'))
                            .append($('<a class="nms-btn nms-btn-primary nms-btn-sm">').attr('href', safePortalUrl).text('Log In to My Bookings'));
                    } else {
                        $prompt
                            .append($('<p style="margin:0 0 8px;font-weight:700;color:#7413DC;">').text('📋 Want to track your bookings?'))
                            .append($('<p style="margin:0 0 12px;font-size:0.85rem;color:#6b7280;">').text('Create an account to manage your bookings. We will email a verification link; set your password securely afterwards.'))
                            .append($('<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">')
                                .append($('<button type="button" id="nms-quick-register" class="nms-btn nms-btn-primary nms-btn-sm" style="white-space:nowrap;">').text('Create Account')))
                            .append($('<p id="nms-quick-reg-msg" style="margin:8px 0 0;font-size:0.8rem;">'));
                    }

                    $ok.append($prompt);
                }

                $ok.show();
                $form[0].reset();
                $('#nms-recurring').trigger('change');
                updateCost();
                // Refresh calendar dots to show the new booking
                loadCalendar(calYear, calMonth);
                $('html, body').animate({ scrollTop: $ok.offset().top - 80 }, 400);
            } else {
                $err.text(res.data.message || 'An error occurred. Please try again.').show();
                $('html, body').animate({ scrollTop: $err.offset().top - 80 }, 400);
            }
        }).fail(function (xhr) {
            // Refused bookings arrive as HTTP 400/403 with the reason in the body.
            $btn.prop('disabled', false).text('Submit Booking Request');
            $err.text((xhr.responseJSON && xhr.responseJSON.data && xhr.responseJSON.data.message) || 'A network error occurred. Please try again.').show();
            $('html, body').animate({ scrollTop: $err.offset().top - 80 }, 400);
        });
    });

    // Clear error state on input
    $(document).on('input change', '.nms-field-error', function () {
        $(this).removeClass('nms-field-error');
    });

    $(document).on('submit', '#mbs-verify-email-form', function(e) {
        e.preventDefault();
        var form = $(this), button = form.find('button'), status = form.find('.mbs-verification-status');
        button.prop('disabled', true); status.text('Requesting verification email…');
        $.post(form.attr('action'), form.serialize()).done(function(res) {
            status.text(res.data && res.data.message ? res.data.message : 'Please try again.');
        }).fail(function() { status.text('Unable to request verification right now. Please retry shortly.'); })
          .always(function() { button.prop('disabled', false); });
    });

    // ── Quick account creation after booking ───────────────────────────────────
    $(document).on('click', '#nms-quick-register', function() {
        var $btn  = $(this);
        var $msg  = $('#nms-quick-reg-msg');

        // Get the details from the last submitted booking (stored in NMS)
        var lastBooking = NMS._lastBookingData || {};

        $btn.prop('disabled', true).text('Creating…');

        $.post(NMS.ajax_url, {
            action:       'mbs_hirer_register',
            nonce:        NMS.nonce,
            name:         lastBooking.name || '',
            email:        lastBooking.email || '',
            phone:        lastBooking.phone || '',
            organisation: lastBooking.organisation || ''
        }, function(res) {
            $btn.prop('disabled', false).text('Create Account');
            if (res.success) {
                $('#nms-create-account-prompt').text(res.data.message);
            } else {
                $msg.text(res.data.message || 'Error creating account.').css('color', '#e74c3c');
            }
        }).fail(function (xhr) {
            $btn.prop('disabled', false).text('Create Account');
            $msg.text((xhr.responseJSON && xhr.responseJSON.data && xhr.responseJSON.data.message) || 'A network error occurred. Please try again.').css('color', '#e74c3c');
        });
    });

    $(document).on('change', '.nms-series-request-form [name="scope"]', function () {
        var $form = $(this).closest('form'), scope = $(this).val();
        $form.find('.nms-series-one').prop('hidden', scope !== 'one').find('select').prop('disabled', scope !== 'one');
        $form.find('.nms-series-selected').prop('hidden', scope !== 'selected').prop('disabled', scope !== 'selected');
        $form.find('.nms-series-from').prop('hidden', scope !== 'from_date').find('input').prop('disabled', scope !== 'from_date');
    });
    $(document).on('submit', '.nms-series-request-form', function (event) {
        event.preventDefault();
        var $form = $(this), $button = $form.find('[type="submit"]'), $result = $form.find('[role="status"]');
        if ($button.prop('disabled')) return;
        if ($form.find('[name="scope"]').val() === 'selected' && !$form.find('.nms-series-selected :checked').length) {
            $result.text('Please select at least one session.'); return;
        }
        $button.prop('disabled', true);
        $result.text('Submitting request…');
        $.post(NMS.ajax_url, $form.serialize() + '&action=mbs_series_request&nonce=' + encodeURIComponent(NMS.nonce))
            .done(function (res) {
                $result.text(res.data && res.data.message ? res.data.message : 'Unable to save your request.');
                if (!res.success) $button.prop('disabled', false);
            }).fail(function (xhr) {
                var data = xhr.responseJSON && xhr.responseJSON.data;
                $result.text(data && data.message ? data.message : 'Unable to confirm receipt. Refresh the page and check Request history before trying again.');
                $button.prop('disabled', false);
            });
    });

    // ── Helpers ────────────────────────────────────────────────────────────────
    function campsiteSchedule() {
        if (!NMS.free_campsite) return;
        var daily = $('#nms-campsite-span').val() !== 'continuous';
        var allDay = $('#nms-allday').val() === '1';
        $('#nms-campsite-slot-group').toggle(daily && !allDay);
        $('#nms-start, #nms-end').prop('readOnly', daily && !allDay);
        if (daily && !allDay) {
            var slot = ($('#nms-campsite-slot').val() || '').split('|');
            $('#nms-start').val(slot[0] || ''); $('#nms-end').val(slot[1] || '');
        }
        $('#nms-recurring').prop('disabled', !daily);
        if (!daily) $('#nms-recurring').val('none').trigger('change');
        updateCost();
    }
    $('#nms-campsite-span, #nms-campsite-slot, #nms-allday').on('change', campsiteSchedule);
    campsiteSchedule();

    function pad(n) { return String(n).padStart(2, '0'); }

    function timeToMins(t) {
        var parts = t.split(':');
        return parseInt(parts[0]) * 60 + parseInt(parts[1]);
    }

    function total2dp(n) { return Number(n).toFixed(2); }

    function formatDate(dateStr) {
        var d = new Date(dateStr + 'T00:00:00');
        return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    }

    function escHtml(str) {
        return String(str || '')
            .replace(/&/g,'&amp;').replace(/</g,'&lt;')
            .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }
});

// Keep a visible, selectable URL when clipboard access is unavailable or denied.
jQuery(function () {
document.addEventListener('click', function (event) {
    var button = event.target.closest('.nms-copy-calendar');
    if (!button) return;
    var panel = button.closest('.nms-calendar-subscribe');
    var input = panel.querySelector('.nms-subscription-url');
    var status = panel.querySelector('.nms-copy-calendar-status');
    input.focus(); input.select();
    if (!navigator.clipboard || !window.isSecureContext) { status.textContent = 'URL selected. Copy it into your calendar app.'; return; }
    navigator.clipboard.writeText(input.value).then(function () { status.textContent = 'Subscription URL copied.'; }, function () { status.textContent = 'URL selected. Copy it into your calendar app.'; });
});
});
