/* Every app's sessions, newest first, on the progress page: a calendar over
   the charts and the activity log under them -
   read from each app's log in localStorage. A session can be deleted here, but
   is edited in the app that recorded it. Each app is described in a line below,
   short, since its own log has the whole of it. */
(function(){
    const showAtMost = 25;
    const kinds = ["Climbing", "Fingerboard", "Other"];   // the time bars', in their order

    // V grades by their number: V9 is below V10, which it isn't as text. As logged, unless British is picked.
    function hardestV(climbs){
        let hardest = climbs.reduce((max, name) => boulderNumber(name) > boulderNumber(max) ? name : max, "");
        return boulderNumber(hardest) < 0 ? "" : gradeName("boulder", hardest);
    }

    const styleNames = { "endurance" : "Endurance", "power" : "Power Endurance" };

    const count = logCount, list = logList;   // common/apps.js

    // The gym session's sport grades, from common/grades.js - 4+ and 6a don't sort as text
    const sportOrder = gymSportOrder;

    // Merged with that day in UKC, its climbs and note are the merge's - see common/ukc.js
    function tradSession(entry){
        let merge = ukc.session(entry);
        let climbs = list(merge.climbs);
        let sport = list(entry.sport), boulders = list(entry.boulders);
        let hardest = climbs.reduce((max, grade) => Math.max(max, ukc.tradLadder.indexOf(grade)), -1);
        let hardestSport = sport.reduce((max, grade) => Math.max(max, sportOrder.indexOf(grade)), -1);
        let grades = [hardest === -1 ? "" : gradeName("trad", ukc.tradLadder[hardest]), hardestSport === -1 ? "" : gradeName("sport", sportOrder[hardestSport]), hardestV(boulders)].filter(grade => grade !== "");
        return { "title" : [climbs.length > 0 || sport.length + boulders.length === 0 ? plural(climbs.length, "trad climb") : "",
                            sport.length > 0 ? plural(sport.length, "sport climb") : "",
                            boulders.length > 0 ? plural(boulders.length, "boulder") : ""].filter(part => part !== "").join(", "),
                 "detail" : joinDetail([grades.length > 0 ? "hardest " + grades.join(" · ") : "", sessionLength(entry)]),
                 "comment" : merge.comment };
    }

    /* The score, just a number. Runs from before the score was kept have
       seconds of pull (or "metres" at 1 m/s), at the game's 3 m/s climb. */
    function gapsSession(entry){
        let pulled = count(entry.seconds ?? entry.metres);
        let score = typeof entry.score === "number" ? entry.score : pulled * 3;
        return { "title" : Math.round(score).toLocaleString("en-GB"),
                 "detail" : "",
                 "unrated" : true,   // its score is points, not stars
                 "tindeq" : entry.input === "tindeq",
                 "comment" : [plural(count(entry.walls ?? entry.gaps), "wall"),
                              count(entry.coins) > 0 ? plural(entry.coins, "coin") : "",
                              Math.round(pulled) + " s pulled",
                              typeof entry.peakKg === "number" ? "max pull " + entry.peakKg + " kg" : ""].filter(part => part !== "").join(" · ") };
    }

    // Boulders, and sport climbs once a session has any
    function gymSession(entry){
        let boulders = list(entry.climbs), sport = list(entry.sport);
        let hardestSport = sport.reduce((max, grade) => Math.max(max, sportOrder.indexOf(grade)), -1);
        let title = [boulders.length > 0 || sport.length === 0 ? plural(boulders.length, "boulder") : "",
                     sport.length > 0 ? plural(sport.length, "sport climb") : ""];
        let hardest = [hardestV(boulders), hardestSport === -1 ? "" : gradeName("sport", sportOrder[hardestSport])].filter(grade => grade !== "");
        return { "title" : title.filter(part => part !== "").join(", "),
                 "detail" : joinDetail([hardest.length > 0 ? "hardest " + hardest.join(" · ") : "", sessionLength(entry)]) };
    }

    function tabataSession(entry){
        let reps = tabataReps(entry);
        let onOff = `${count(entry.work)}s on, ${count(entry.rest)}s off`;
        return typeof entry.setRest === "number"
            ? { "title" : typeof entry.routine === "string" && entry.routine ? entry.routine : "Repeaters",
                "detail" : plural(count(entry.sets), "set") + " of " + reps + " · " + onOff }
            : { "title" : plural(reps, "rep") + (typeof entry.grade === "string" && entry.grade ? " of " + entry.grade : ""), "detail" : onOff };
    }
    // how each app's session reads here; which count and their minutes and climbs are common/apps.js's
    const lines = {
        "boulderLog" : { "kind" : "Climbing", "line" : gymSession },
        "gilfordLog" : { "kind" : "Climbing",
          "line" : entry => ({ "title" : plural(list(entry.climbs).length, "climb"), "detail" : sessionLength(entry) }) },
        "dansLoftLog" : { "kind" : "Climbing",
          "line" : entry => ({ "title" : plural(list(entry.climbs).length, "climb"), "detail" : sessionLength(entry) }) },
        "enduranceLog" : { "kind" : "Climbing",
          "line" : entry => ({ "title" : (styleNames[entry.style] || entry.style || "Endurance")
                                   + (entry.maxGrade ? " off " + entry.maxGrade : ""),
                               "detail" : joinDetail([plural(count(entry.sets), "set"), count(entry.climbs) + " climbs", sessionLength(entry)]) }) },
        "lapTimerLog" : { "kind" : "Climbing",
          "line" : entry => ({ "title" : plural(count(entry.laps), "lap") + (typeof entry.grade === "string" && entry.grade ? " of " + entry.grade : ""),
                               "detail" : formatClock(count(entry.total) / 1000) + " on the clock" }) },
        "loftLog" : { "kind" : "Other",
          "line" : entry => ({ "title" : plural(count(entry.moves), "move"),
                               "detail" : formatClock(count(entry.seconds)) + " on the clock" }) },
        "rockRingsLog" : { "kind" : "Fingerboard",
          "line" : entry => ({ "title" : (entry.difficulty || "original") + " workout", "detail" : "" }) },
        "tradLog" : { "kind" : "Climbing", "line" : tradSession },
        "noHangsLog" : { "kind" : "Fingerboard", "line" : () => ({ "title" : "Sub-max daily", "detail" : "" }) },
        // as chosen when saved; before that, repeaters are fingerboard sessions and a classic Tabata is not
        "tabataLog" : { "kind" : entry => kinds.includes(entry.kind) ? entry.kind : typeof entry.setRest === "number" ? "Fingerboard" : "Other",
          "line" : tabataSession },
        "maxPullLog" : { "kind" : "Fingerboard",
          "line" : entry => ({ "title" : joinDetail([count(entry.left) ? "L " + entry.left + " kg" : "", count(entry.right) ? "R " + entry.right + " kg" : ""]),
                               "detail" : count(entry.hang) ? "max hang " + entry.hang + " kg" : "", "unrated" : true }) },
        // a run on the screen is a game, not training
        "gapsLog" : { "kind" : "Other", "line" : gapsSession },
        "entornsLog" : { "kind" : "Other", "line" : gapsSession }
    };
    const apps = trainingLogs.map(log => Object.assign({}, log, lines[log.key]));

    // An Outside session from before it was timed, or a UKC day, counts for no minutes
    function readLog(app){
        return countedSessions(app).map(entry => {
            let described;
            try {
                described = app.line(entry);
            } catch(err){
                described = { "title" : "session", "detail" : "" };
            }
            return {
                "date" : entry.date,
                "id" : entry.id || 0,
                "app" : app,
                "comment" : described.comment ?? (typeof entry.comment === "string" ? entry.comment : ""),
                "rating" : count(entry.rating) || count(entry.score),
                "minutes" : sessionMinutes(app, entry),
                "kind" : typeof app.kind === "function" ? app.kind(entry) : app.kind,
                "climbs" : sessionClimbs(app, entry),
                "unrated" : described.unrated === true,
                "tindeq" : described.tindeq === true,
                "title" : described.title,
                "detail" : described.detail,
                "name" : typeof entry.title === "string" ? entry.title.slice(0, titleLimit) : ""   // the title typed for it, if any
            };
        });
    }

    /* An imported UKC logbook as a session a day, less the trad climbs of a day
       merged into a trad app session - there are none left of a day all trad. It
       is edited in UKC, so its link goes there, and it has no rating. */
    const ukcApp = { "name" : "UKC", "href" : "https://www.ukclimbing.com/logbook/" };

    function ukcSessions(){
        let days = {};
        ukc.climbs().forEach(climb => {
            (days[climb.date] = days[climb.date] || []).push(climb);
        });
        return Object.keys(days).map(date => {
            let climbs = days[date];
            let hardest = ukc.hardest(climbs);
            let named = hardest !== null && typeof hardest.name === "string" && hardest.name !== "";
            return {
                "date" : date,
                "id" : 0,
                "app" : ukcApp,
                "readOnly" : true,
                "climbs" : climbs.length,
                "comment" : named && hardest.notes ? hardest.name + ": " + hardest.notes : "",
                "rating" : 0,
                "title" : ukc.summary(climbs),
                "detail" : [named ? "hardest " + hardest.name + " (" + gradeName(hardest.type, hardest.grade) + ")" : "",
                            [...new Set(climbs.map(climb => climb.crag).filter(crag => crag))].join(", ")]
                    .filter(part => part !== "").join(" · ")
            };
        });
    }

    // the apps whose own log reopens a session to edit - see editFromLink() in common/functions.js
    const editable = ["boulderLog", "gilfordLog", "dansLoftLog", "tradLog", "tabataLog", "maxPullLog"];

    function row(session){
        let folder = /^\/training\/([a-z]+)\//.exec(session.app.href);
        let edit = !session.readOnly && session.id && editable.includes(session.app.key)
            ? `<a class="icon-button demo-icon icon-wrench" href="${session.app.href}#edit-${session.id}" aria-label="Edit session ${escapeHtml(logDate(session.date))}"></a>` : "";
        let remove = !session.readOnly && session.id ? logButton("delete", session, "icon-trash", "Delete", session.app.key) : "";
        let hurt = session.readOnly ? "" : injuryScoreText(session.app.key, session.id);
        return logEntry({
            "date" : session.date,
            "icon" : folder ? appIcon(folder[1], "log-app-icon") : "",
            "name" : session.name || session.app.name,
            "titled" : session.name !== "" && session.name !== undefined,
            "summary" : escapeHtml(session.title)
                + (session.detail ? ' <span class="log-detail">· ' + escapeHtml(session.detail) + '</span>' : "")
                + (hurt ? ' <span class="log-detail">· ' + hurt + '</span>' : ""),
            "face" : session.unrated ? "" : sessionStars(session),
            "note" : session.comment,
            "buttons" : edit + remove
        });
    }

    let sessions = [];
    apps.forEach(app => { sessions = sessions.concat(readLog(app)); });
    sessions = sessions.concat(ukcSessions());
    if(sessions.length === 0){ return; }

    // by the day climbed, and by when it was saved where two share a date
    sessions.sort((a, b) => a.date === b.date ? b.id - a.id : b.date.localeCompare(a.date));
    let shown = sessions.slice(0, showAtMost);

    let table = document.getElementById("allLogs");
    table.innerHTML = '<div class="log-list">' + shown.map(row).join("") + '</div>';
    table.addEventListener("click", logClicked);

    // "Last 30 days · 6 sessions · 1h 49m · 5 climbs", today and the
    // days before it - the time trained from the apps that keep it, and nothing
    // said of it with none
    function periodLine(days){
        let since = new Date(Date.parse(today()) - (days - 1) * 86400000).toISOString().slice(0, 10);
        let inPeriod = sessions.filter(session => session.date >= since);
        let trained = sessionLength({ "minutes" : Math.round(inPeriod.reduce((total, session) => total + (session.minutes || 0), 0)) });
        let climbed = inPeriod.reduce((total, session) => total + (session.climbs || 0), 0);
        return ["Last " + days + " days", plural(inPeriod.length, "session"), trained, plural(climbed, "climb")]
            .filter(part => part !== "").join(" · ");
    }
    document.getElementById("sessionsStats").innerText = periodLine(30);

    /* Time trained over the period picked above the charts, an app a row on one
       scale with the period before as a line across it, as the grade charts have:
       grouped by kind of training in its order, biggest first within it. The
       climbs done under it the same, a row a kind of climb. */
    const minutesText = minutes => minutes > 0 ? sessionLength({ "minutes" : Math.max(1, Math.round(minutes)) }) : "0 min";
    const shareText = (part, whole) => whole === 0 || part === 0 ? "0%" : part / whole < 0.01 ? "<1%" : Math.round(part / whole * 100) + "%";
    const minutesOf = list => list.reduce((sum, session) => sum + session.minutes, 0);

    // "Climbing: 1h 30m, 20 min before", as a column's hover text has it
    function rowTitle(name, now, before, period){
        return name + ": " + withBefore(now, period.previous ? before : null);
    }

    function totalLine(now, before, period){
        return withBefore(now, period.previous ? before : null);
    }

    function changeLine(now, before, nowValue, beforeValue, period, asShare){
        return withChange(now, period.previous ? before : null, nowValue, beforeValue, asShare);
    }

    function drawTimeBars(period){
        let timed = sessions.filter(session => session.minutes > 0);
        let inside = range => range ? timed.filter(session => session.date >= range.from && session.date <= range.to) : [];
        let now = inside(period.current), before = inside(period.previous);
        let figure = document.getElementById("timeFigure");
        figure.hidden = now.length + before.length === 0;
        if(figure.hidden){ return; }

        let total = minutesOf(now);
        let byApp = list => list.reduce((apps, session) => {
            apps[session.app.name] = (apps[session.app.name] || 0) + session.minutes;
            return apps;
        }, {});
        let rows = kinds.flatMap(kind => {
            let apps = byApp(now.filter(session => session.kind === kind));
            let was = byApp(before.filter(session => session.kind === kind));
            let names = Object.keys(apps).concat(Object.keys(was).filter(app => !(app in apps)));
            return names.sort((a, b) => (apps[b] || 0) - (apps[a] || 0)).map(app => {
                let minutes = apps[app] || 0, previous = period.previous ? was[app] || 0 : null;
                return { "name" : app, "cls" : "train-climbing", "value" : minutes, "before" : previous,
                    "text" : minutesText(minutes), "share" : shareText(minutes, total),
                    "title" : rowTitle(app, minutesText(minutes), minutesText(previous || 0), period) };
            });
        });
        let bars = document.getElementById("timeBars");
        bars.innerHTML = barRows(rows);
        bars.setAttribute("aria-label", "Time trained by app: " + rows.map(row => row.title).join("; "));
        let previous = minutesOf(before);
        document.getElementById("timeTotal").innerHTML = changeLine(minutesText(total), minutesText(previous), total, previous, period, true);
        document.getElementById("timeLegend").innerHTML = period.legend;
    }

    // From what the grade charts count (progress/charts.js)
    function drawKindBars(period){
        let figure = document.getElementById("kindFigure");
        if(typeof climbsByKind !== "function"){ figure.hidden = true; return; }
        let now = climbsByKind(period.current), before = period.previous ? climbsByKind(period.previous) : null;
        let total = now.reduce((sum, part) => sum + part.count, 0);
        let previous = before ? before.reduce((sum, part) => sum + part.count, 0) : 0;
        figure.hidden = total + previous === 0;
        if(figure.hidden){ return; }

        let rows = now.map((part, index) => {
            let was = before ? before[index].count : null;
            return { "name" : part.name, "cls" : "train-climbing", "value" : part.count, "before" : was,
                "text" : String(part.count), "share" : shareText(part.count, total),
                "title" : rowTitle(part.name, part.count, was, period) };
        }).filter(row => row.value > 0 || row.before > 0);
        let bars = document.getElementById("kindBars");
        bars.innerHTML = barRows(rows);
        bars.setAttribute("aria-label", period.label + totalLine(plural(total, "climb"), previous, period) + ". " + rows.map(row => row.title).join("; "));
        document.getElementById("kindTotal").innerHTML = changeLine(plural(total, "climb"), previous, total, previous, period, true);
        document.getElementById("kindLegend").innerHTML = period.legend;
    }

    // charts.js draws them again when the range changes
    window.drawProgressBars = function(){
        if(typeof progressPeriod !== "function"){ return; }
        let period = progressPeriod();
        drawTimeBars(period);
        drawKindBars(period);
        if(typeof showProgressParts === "function"){ showProgressParts(); }
    };
    drawProgressBars();


    if(sessions.length > shown.length){
        document.getElementById("sessionsFoot").innerHTML = "The last " + shown.length + " of " + sessions.length
            + ". The rest are in each app, under the i. " + document.getElementById("sessionsFoot").innerHTML;
    }
    document.getElementById("sessions").hidden = false;
    document.getElementById("activity").hidden = false;

    /* A square a day, GitHub style: weeks left to right, Monday at the top, in the
       colour of the hardest grade climbed that day - the charts' easy, medium,
       hard and very hard - or plain for a day with sessions but no grade in them.
       18 weeks at a time, about 120 days, with arrows back through three of them:
       a year. Tindeq sessions are left off it. */
    const perDay = {};
    sessions.filter(session => !session.tindeq).forEach(session => { (perDay[session.date] = perDay[session.date] || []).push(session); });

    // A day's sessions as the log names them, a line each - its hover text, and what a tap shows
    function daySays(date){
        return [logDate(date)].concat((perDay[date] || []).map(session =>
            session.app.name + ": " + session.title + (session.detail ? " · " + session.detail : ""))).join("\n");
    }
    const hardest = typeof hardestBands === "function" ? hardestBands() : {};

    // a day with no grade in it, blue for rock rings, laps with no grade, or a tabata counted as climbing or fingerboard
    const isWorkout = session => session.app.key === "rockRingsLog" || session.app.key === "lapTimerLog"
        || (session.app.key === "tabataLog" && session.kind !== "Other");

    // a timed day darker the longer it trained: faintest to 10 minutes, solid from an hour
    const shadeFrom = 10, shadeTo = 60, faintest = 0.45;
    const timeOpacity = minutes => faintest + (1 - faintest) * Math.min(1, Math.max(0, (minutes - shadeFrom) / (shadeTo - shadeFrom)));
    const dayLength = 86400000;
    const calendarWeeks = 18;
    const calendarPages = 3;
    const calendar = document.getElementById("sessionCalendar");
    let calendarPage = 0;   // 0 is the latest
    let calendarWidth = 0;

    function chevron(path){
        return `<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;
    }

    function drawCalendar(){
        const left = 26, top = 14;
        let step = Math.min(18, (calendarWidth - left) / calendarWeeks);   // squares no bigger than 16px
        let size = step - 2;
        let width = left + calendarWeeks * step;
        let now = Date.parse(today());   // a UTC day, as the apps store them
        let thisMonday = now - ((new Date(now).getUTCDay() + 6) % 7) * dayLength;
        let start = thisMonday - ((calendarPage + 1) * calendarWeeks - 1) * 7 * dayLength;
        let last = Math.min(now, start + (calendarWeeks * 7 - 1) * dayLength);
        let days = 0, squares = "", months = "", lastMonth = -1, lastLabel = -4;

        for(let week = 0; week < calendarWeeks; week++){
            let monday = start + week * 7 * dayLength;
            let month = new Date(monday).getUTCMonth();
            // a month's name where it starts, with room for it and clear of the last one
            if(month !== lastMonth && week - lastLabel >= 3 && left + week * step + 16 <= width){
                months += `<text x="${(left + week * step).toFixed(1)}" y="9">${logMonths[month]}</text>`;
                lastLabel = week;
            }
            lastMonth = month;
            for(let day = 0; day < 7 && monday + day * dayLength <= last; day++){
                let date = new Date(monday + day * dayLength).toISOString().slice(0, 10);
                let daySessions = perDay[date] || [];
                let count = daySessions.length;
                let band = hardest[date];
                if(count > 0){ days++; }
                let kind = count === 0 ? "none" : band ? band.cls : daySessions.some(isWorkout) ? "workout" : "plain";
                let minutes = daySessions.reduce((total, session) => total + (session.minutes || 0), 0);
                let shade = minutes > 0 ? `; fill-opacity: ${timeOpacity(minutes).toFixed(2)}` : "";
                squares += `<rect class="day ${kind}" data-date="${date}" style="--week: ${week}${shade}" x="${(left + week * step).toFixed(1)}"`
                    + ` y="${(top + day * step).toFixed(1)}" width="${size.toFixed(1)}" height="${size.toFixed(1)}" rx="2">`
                    + `<title>${escapeHtml(count === 0 ? logDate(date) + ": no sessions" : daySays(date))}</title></rect>`;
            }
        }
        let weekdays = [["Mon", 0], ["Wed", 2], ["Fri", 4]]
            .map(([name, row]) => `<text x="0" y="${(top + row * step + size - 1).toFixed(1)}">${name}</text>`).join("");
        // "11 May - 13 Sep 2026", the first year only where it differs
        let from = logDateParts(new Date(start).toISOString().slice(0, 10));
        let to = logDateParts(new Date(last).toISOString().slice(0, 10));
        let span = `${from.day}${from.year === to.year ? "" : " " + from.year} – ${to.day} ${to.year}`;

        calendar.innerHTML = `<svg class="calendar" width="${width.toFixed(1)}" viewBox="0 0 ${width.toFixed(1)} ${Math.ceil(top + 7 * step)}" role="img"`
            + ` aria-label="${span}: ${plural(days, "day")} climbed">${months}${weekdays}${squares}</svg>`
            + `<div class="calendar-nav" style="max-width: ${width.toFixed(1)}px">`
            + `<button type="button" class="step-arrow calendar-arrow" data-calendar="1" aria-label="Earlier weeks"${calendarPage === calendarPages - 1 ? " disabled" : ""}>${chevron("M10 3 5 8l5 5")}</button>`
            + `<p class="sessions-note calendar-key">${span} &middot; ${plural(days, "day")} climbed</p>`
            + `<button type="button" class="step-arrow calendar-arrow" data-calendar="-1" aria-label="Later weeks"${calendarPage === 0 ? " disabled" : ""}>${chevron("M6 3l5 5-5 5")}</button>`
            + `</div>`;
    }

    calendar.addEventListener("click", event => {
        // a day with sessions: the hover text, which a phone has no hover to show
        let day = event.target.closest(".day:not(.none)");
        if(day !== null){
            event.stopPropagation();   // or the page's own listener closes the note again
            showNote(day, daySays(day.dataset.date), "", "Sessions on " + day.dataset.date);
            return;
        }
        let arrow = event.target.closest("[data-calendar]");
        if(arrow === null || arrow.disabled){ return; }
        calendarPage = Math.max(0, Math.min(calendarPages - 1, calendarPage + Number(arrow.dataset.calendar)));
        drawCalendar();
        calendar.querySelector(`[data-calendar="${arrow.dataset.calendar}"]`).focus();   // keep the keyboard where it was
    });

    // drawn to its column, and again when that changes width - a window resized, or a phone turned
    function fitCalendar(){
        let width = Math.round(calendar.clientWidth) || 520;
        if(width === calendarWidth){ return; }
        calendarWidth = width;
        drawCalendar();
    }
    fitCalendar();
    // in the next frame: a fold opened can bring on the scrollbar, which would set it off again in this one
    if(typeof ResizeObserver === "function"){ new ResizeObserver(() => requestAnimationFrame(fitCalendar)).observe(calendar); }
})();
