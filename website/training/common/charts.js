/* Charts of climbs by grade, as plain SVG strings: the progress page's and the
   session summary's (common/summary.js). And the climbs a saved session holds,
   by kind, whichever app's log it is from. Needs common/grades.js; a gym
   session's sport grades also want common/ukc.js, the tick list's routes
   gilford-routes.js and the loft's dansloft-routes.js. */

// 1, 2 or 5 times a power of ten - whole numbers only, a count is never 2.5
function niceStep(rough){
    if(rough <= 1){ return 1; }
    let power = Math.pow(10, Math.floor(Math.log10(rough)));
    let scaled = rough / power;
    return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10) * power;
}

// A column with its top corners rounded and its foot square on the baseline
function columnPath(x, y, width, height){
    let r = Math.min(4, width / 2, height);
    return `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}`
        + `Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`;
}

/* One column chart, drawn at the width it is shown at so its 11px labels stay 11px.

   groups : [{ label, title, value, cls, before, dogs, flashes, falls }]

   Dogs are part of value, drawn faint on top of the rest; flashes are a small
   number with a lightning bolt over the bar, and falls a small red number under
   the grade.

   Where there is something to compare with, `before` is its count, drawn as a
   thin line across the bar at that height - enough to see up or down at a
   glance without a second bar competing with the first. */
function columnChart(groups, ariaLabel, width){
    const height = 200;
    const left = 26, right = 4;
    const top = groups.some(group => group.flashes > 0) ? 30 : 16;
    const bottom = groups.some(group => group.falls > 0) ? 34 : 22;
    const plotWidth = width - left - right, plotHeight = height - top - bottom;

    let most = 0;
    groups.forEach(group => { most = Math.max(most, group.value, group.before || 0); });
    let step = niceStep(most / 4);
    let ceiling = Math.max(step, Math.ceil(most / step) * step);
    let yOf = value => top + plotHeight - (value / ceiling) * plotHeight;

    let svg = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(ariaLabel)}">`;

    // grid and y labels, behind everything
    for(let tick = 0; tick <= ceiling; tick += step){
        let y = yOf(tick);
        svg += `<line class="${tick === 0 ? "axis" : "grid"}" x1="${left}" x2="${width - right}" y1="${y}" y2="${y}" />`
            + `<text class="tick" x="${left - 6}" y="${y + 4}" text-anchor="end">${tick}</text>`;
    }

    let slot = plotWidth / groups.length;
    // a grade label needs about 20px, 5.10a more; short of that - a lot of grades on a
    // phone - every other one is shown, or every third...
    let longest = Math.max(0, ...groups.map(group => group.label.length));
    let labelWidth = longest > 4 ? longest * 7 : 20;
    let labelEvery = Math.max(1, Math.ceil(groups.length / Math.floor(plotWidth / labelWidth)));
    let barWidth = Math.min(40, slot * 0.66);

    if(groups.some(group => group.falls > 0)){
        svg += `<text class="falls" x="0" y="${height - bottom + 28}" text-anchor="start">Falls</text>`;
    }

    groups.forEach((group, index) => {
        let x = left + slot * index + (slot - barWidth) / 2;
        let centre = x + barWidth / 2;
        let total = group.value;

        svg += `<g class="column" style="--i:${index}"><title>${escapeHtml(group.title)}</title>`
            + `<rect class="hit" x="${left + slot * index}" y="${top}" width="${slot}" height="${plotHeight}" />`;

        let dogs = Math.min(total, group.dogs || 0);
        if(dogs > 0){
            let sent = total - dogs;
            svg += `<path class="bar dog ${group.cls}" d="${columnPath(x, yOf(total), barWidth, yOf(sent) - yOf(total))}" />`;
            if(sent > 0){ svg += `<rect class="bar ${group.cls}" x="${x}" y="${yOf(sent)}" width="${barWidth}" height="${yOf(0) - yOf(sent)}" />`; }
        } else if(total > 0){
            svg += `<path class="bar ${group.cls}" d="${columnPath(x, yOf(total), barWidth, yOf(0) - yOf(total))}" />`;
        }

        // the one before, a little wider than the bar so it shows over it
        if(group.before){
            let y = yOf(group.before);
            svg += `<line class="before" x1="${x - 3}" x2="${x + barWidth + 3}" y1="${y}" y2="${y}" />`;
        }

        // the count sits on its bar, unless the line would run through it -
        // then above the line, so it never reads as the line's number
        if(total > 0 && barWidth >= 8){
            let y = yOf(total) - 5;
            let line = group.before > total ? yOf(group.before) : null;
            if(line !== null && y - line < 14){ y = line - 5; }
            svg += `<text class="count" x="${centre}" y="${y}" text-anchor="middle">${total}</text>`;
            if(group.flashes > 0){
                // the bolt left of the number, the pair centred over the bar
                let flashY = y - 13, width = String(group.flashes).length * 6 + 8;
                let x0 = centre - width / 2;
                svg += `<g class="flashes"><path transform="translate(${x0},${flashY - 8}) scale(0.4)" d="M14 2 4.5 13.5H11L9.5 22 19.5 9.5H13z" />`
                    + `<text x="${x0 + 9}" y="${flashY}" text-anchor="start">${group.flashes}</text></g>`;
            }
        }

        if(index % labelEvery === 0){
            svg += `<text class="label" x="${centre}" y="${height - bottom + 15}" text-anchor="middle">${escapeHtml(group.label)}</text>`;
        }
        if(group.falls > 0){
            svg += `<text class="falls" x="${centre}" y="${height - bottom + 28}" text-anchor="middle">${group.falls}</text>`;
        }
        svg += `</g>`;
    });

    return svg + `</svg>`;
}

/* One series over time, spaced by date: body weight, or an injury's scores.

   points : [{ date, value, title }], in order
   range  : [least, most] of the axis; left out, whole steps round the values */
function lineChart(points, ariaLabel, width, range){
    if(points.length === 0){ return ""; }
    const height = 200;
    const left = 32, right = 8, top = 12, bottom = 22;
    let values = points.map(point => point.value);
    let [least, most] = range || [Math.min(...values), Math.max(...values)];
    let step = niceStep((most - least) / 4);
    let floor = Math.floor(least / step) * step;
    let ceiling = Math.max(floor + step, Math.ceil(most / step) * step);
    let yOf = value => top + (height - top - bottom) * (1 - (value - floor) / (ceiling - floor));
    let first = Date.parse(points[0].date), days = Date.parse(points[points.length - 1].date) - first;
    // all on one day: spread evenly
    let xOf = (point, index) => left + (width - left - right) * (days > 0 ? (Date.parse(point.date) - first) / days
        : points.length > 1 ? index / (points.length - 1) : 0.5);

    let svg = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(ariaLabel)}">`;
    for(let tick = floor; tick <= ceiling; tick += step){
        svg += `<line class="${tick === floor ? "axis" : "grid"}" x1="${left}" x2="${width - right}" y1="${yOf(tick)}" y2="${yOf(tick)}" />`
            + `<text class="tick" x="${left - 6}" y="${yOf(tick) + 4}" text-anchor="end">${tick}</text>`;
    }
    let at = points.map((point, index) => [xOf(point, index).toFixed(1), yOf(point.value).toFixed(1)]);
    svg += `<polyline class="line" points="${at.map(spot => spot.join(",")).join(" ")}" />`;
    points.forEach((point, index) => {
        svg += `<circle class="dot" cx="${at[index][0]}" cy="${at[index][1]}" r="3.5"><title>${escapeHtml(point.title)}</title></circle>`;
    });
    // the first day and the last
    let label = (point, x, anchor) => `<text class="label" x="${x}" y="${height - 6}" text-anchor="${anchor}">${escapeHtml(logDate(point.date))}</text>`;
    svg += days > 0 ? label(points[0], left, "start") + label(points[points.length - 1], width - right, "end")
        : label(points[0], left + (width - left - right) / 2, "middle");
    return svg + `</svg>`;
}

/* Columns side by side in each group, a colour a series, each series against the
   axis it names - left or right - so two scales can share one chart.

   groups : [{ label, title, values : { key : number } }]
   series : [{ key, name, cls, axis }] */
function groupedBarChart(groups, series, ariaLabel, width){
    const height = 200;
    const top = 30, bottom = 22, left = 30;   // room over the tallest bar for its figure on end
    let logged = each => groups.some(group => Number(group.values[each.key]) > 0);
    let sides = ["left", "right"].filter(side => series.some(each => each.axis === side && logged(each)));
    if(sides.length === 0){ sides = [series[0].axis]; }
    let right = sides.includes("right") ? 30 : 4;
    let plotWidth = width - left - right, plotHeight = height - top - bottom;

    // each axis from a step under its least, not 0, so days close together can be told apart
    let scales = {};
    sides.forEach(side => {
        let values = [];
        groups.forEach(group => series.filter(each => each.axis === side).forEach(each => {
            let value = Number(group.values[each.key]) || 0;
            if(value > 0){ values.push(value); }
        }));
        let most = Math.max(0, ...values), least = Math.min(most, ...values);
        let step = niceStep(most > least ? (most - least) / 3 : most / 4);
        let floor = Math.max(0, (Math.floor(least / step) - 1) * step);
        scales[side] = { "step" : step, "floor" : floor, "ceiling" : Math.max(floor + step, Math.ceil(most / step) * step) };
    });
    let yOf = (side, value) => {
        let { floor, ceiling } = scales[side];
        return top + plotHeight - ((Math.max(value, floor) - floor) / (ceiling - floor)) * plotHeight;
    };

    let svg = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(ariaLabel)}">`;
    // the grid is the first axis's; the other's ticks sit at their own heights
    sides.forEach((side, index) => {
        let { step, floor, ceiling } = scales[side];
        let cls = series.find(each => each.axis === side).cls;
        for(let tick = floor; tick <= ceiling; tick += step){
            let y = yOf(side, tick);
            if(index === 0){
                svg += `<line class="${tick === floor ? "axis" : "grid"}" x1="${left}" x2="${width - right}" y1="${y}" y2="${y}" />`;
            }
            svg += side === "left"
                ? `<text class="tick" x="${left - 6}" y="${y + 4}" text-anchor="end">${tick}</text>`
                : `<text class="tick tick-right ${cls}" x="${width - right + 6}" y="${y + 4}" text-anchor="start">${tick}</text>`;
        }
    });

    let slot = plotWidth / groups.length;
    let labelEvery = Math.max(1, Math.ceil(groups.length / Math.floor(plotWidth / 44)));
    let gap = 2;
    let barWidth = Math.min(16, (slot * 0.8 - gap * (series.length - 1)) / series.length);
    let groupWidth = barWidth * series.length + gap * (series.length - 1);

    groups.forEach((group, index) => {
        let start = left + slot * index + (slot - groupWidth) / 2;
        svg += `<g class="column" style="--i:${index}"><title>${escapeHtml(group.title)}</title>`
            + `<rect class="hit" x="${left + slot * index}" y="${top}" width="${slot}" height="${plotHeight}" />`;
        series.forEach((each, at) => {
            let value = Number(group.values[each.key]) || 0;
            if(value <= 0){ return; }
            let y = yOf(each.axis, value);
            let x = start + at * (barWidth + gap);
            svg += `<path class="bar ${each.cls}" d="${columnPath(x, y, barWidth, yOf(each.axis, 0) - y)}" />`;
            // its figure on top: across if it fits over the bar, else on end, else none
            let text = String(value), centre = x + barWidth / 2;
            if(text.length * 6 <= barWidth + gap){
                svg += `<text class="count" x="${centre}" y="${y - 4}" text-anchor="middle">${text}</text>`;
            } else if(barWidth + gap >= 10){
                svg += `<text class="count" transform="translate(${centre + 4},${y - 3}) rotate(-90)" text-anchor="start">${text}</text>`;
            }
        });
        if(index % labelEvery === 0){
            svg += `<text class="label" x="${start + groupWidth / 2}" y="${height - bottom + 15}" text-anchor="middle">${escapeHtml(group.label)}</text>`;
        }
        svg += `</g>`;
    });
    return svg + `</svg>`;
}

/* A bar a row on one scale, the column chart turned on its side: name, bar, value.

   rows : [{ name, cls, value, before, text, share, title, open }]

   `before` is the line across the bar, as on a column. A row with `open` (true or
   false) is a button, with a chevron by its name. */
function barRows(rows){
    let most = Math.max(1, ...rows.map(row => Math.max(row.value, row.before || 0)));
    let at = value => (value / most * 100).toFixed(1) + "%";
    return rows.map((row, index) => {
        let button = typeof row.open === "boolean";
        let tag = button ? "button" : "div";
        return `<${tag} class="bar-row ${row.cls}" style="--i:${index}" title="${escapeHtml(row.title)}"`
            + (button ? ` type="button" data-row="${index}" aria-expanded="${row.open}" aria-label="${escapeHtml(row.label || row.title)}"` : "") + `>`
            + `<span class="bar-name">${escapeHtml(row.name)}`
            + (button ? `<svg class="bar-chevron" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 6l4 4 4-4"/></svg>` : "") + `</span>`
            + `<span class="bar-track">` + (row.value > 0 ? `<span class="bar-fill" style="width: ${at(row.value)}"></span>` : "")
            + (row.before ? `<span class="before" style="left: ${at(row.before)}"></span>` : "") + `</span>`
            + `<span class="bar-value"><strong>${escapeHtml(row.text)}</strong>`
            + (row.share ? ` <span class="bar-share">${escapeHtml(row.share)}</span>` : "") + `</span>`
            + `</${tag}>`;
    }).join("");
}

/* A range a row on one scale, Max Pull's rough guide: a bar from low to high, a mark
   at the middle, dashed where extended, and one line across every row for the user.

   rows : [{ name, band: [low, middle, high], extended, label }]
   you  : { value, label } or null
   scale: { min, max, step } */
function rangeRows(rows, you, scale){
    let at = value => Math.max(0, Math.min(1, (value - scale.min) / (scale.max - scale.min)));
    let pct = value => (at(value) * 100).toFixed(1) + "%";
    let html = `<div class="range-rows">`;
    if(you){
        let where = at(you.value);
        let side = where > 0.75 ? " end" : where < 0.25 ? " start" : "";
        html += `<div class="range-you${side}" style="--at: ${where.toFixed(4)}" aria-hidden="true"><span class="range-you-label">${escapeHtml(you.label)}</span></div>`;
    }
    rows.forEach(row => {
        let [low, middle, high] = row.band;
        html += `<div class="range-row${row.extended ? " extended" : ""}" role="img" aria-label="${escapeHtml(row.label)}">`
            + `<span class="range-name">${escapeHtml(row.name)}</span><span class="range-track">`
            + `<span class="range-wide" style="left: ${pct(low)}; width: calc(${pct(high)} - ${pct(low)})"></span>`
            + `<span class="range-median" style="left: ${pct(middle)}"></span>`
            + `</span></div>`;
    });
    html += `<div class="range-axis" aria-hidden="true"><span></span><span class="range-ticks">`;
    for(let tick = scale.min; tick <= scale.max; tick += scale.step){
        html += `<span style="left: ${pct(tick)}">${tick}</span>`;
    }
    return html + `</span></div></div>`;
}

function chartLegend(items){
    if(items.length === 0){ return ""; }
    return `<p class="legend">` + items.map(item =>
        `<span class="legend-item"><span class="swatch ${item.cls}" aria-hidden="true"></span>${escapeHtml(item.name)}</span>`
    ).join("") + `</p>`;
}

/* The grades a chart has a column for */

function boulderRung(grade){
    let rung = Number(String(grade).replace("V", ""));
    return /^V\d+$/.test(grade) && isFinite(rung) ? rung : -1;
}

// 5 to 7b always, as the Gilford wall grades them; anything else on the ladder once climbed
var sportAlways = ["5", "5+", "6a", "6a+", "6b", "6c", "7a", "7a+", "7b"];

function sportColumns(present){
    let columns = sportLadder.filter(grade => sportAlways.includes(grade) || present.includes(grade));
    let offLadder = [...new Set(present.filter(grade => !sportLadder.includes(grade)))];
    return columns.concat(offLadder);
}

// V0 to V8 always, and on up to the hardest one climbed; VB once climbed
function vColumns(present){
    let hardest = present.reduce((max, grade) => Math.max(max, boulderRung(grade)), 8);
    let columns = present.includes("VB") ? ["VB"] : [];
    for(let rung = 0; rung <= hardest; rung++){ columns.push("V" + rung); }
    return columns;
}

// f4 to f7B the same, f3 once climbed
function fontColumns(present){
    let hardest = present.reduce((max, grade) => Math.max(max, fontBoulderOrder.indexOf(grade)), fontBoulderOrder.indexOf("f7B"));
    return fontBoulderOrder.slice(present.includes("f3") ? 0 : 1, hardest + 1);
}

/* Boulders are charted in Font, V or British, as picked (gradeChoices in grades.js), whichever
   they were logged in: a V grade as Font is the first Font grade that counts as
   it, so the two only roughly agree. British is kept as V, the grades that share
   one in the easiest's column, and named by gradeName() */
function boulderChartFont(){
    return gradeChoice("boulder") === "font";
}

function boulderChartBritish(){
    return gradeChoice("boulder") === "british";
}

function boulderChartGrade(grade){
    if(boulderChartBritish()){ return boulderStep(grade); }
    return boulderChartFont() ? boulderFont(grade) : boulderV(grade);
}

function boulderColumns(present){
    if(boulderChartBritish()){ return vColumns(present).filter(grade => boulderStep(grade) === grade); }
    return boulderChartFont() ? fontColumns(present) : vColumns(present);
}

// British adjectival grades: VD to E2 always, the rest once climbed
var tradAlways = ["VD", "S", "HS", "VS", "HVS", "E1", "E2"];

function tradColumns(present){
    return tradLadder.filter(grade => tradAlways.includes(grade) || present.includes(grade));
}

// HD and the like share a grade with the one below in other systems, so are charted as it
function tradChartGrade(grade){
    return tradStep(gradeChoice("trad"), grade);
}

// Each kind of climb a chart is drawn for: its columns, a grade as charted, its grade colours and what one is called
var climbKinds = {
    "sport"   : { "columns" : sportColumns,   "shown" : sportStep,         "band" : gradeBands.sport,   "noun" : "climb",      "title" : "Sport" },
    "boulder" : { "columns" : boulderColumns, "shown" : boulderChartGrade, "band" : gradeBands.boulder, "noun" : "boulder",    "title" : "Bouldering" },
    "trad"    : { "columns" : tradColumns,    "shown" : tradChartGrade,    "band" : gradeBands.trad,    "noun" : "trad climb", "title" : "Trad" }
};

/* The climbs in one saved session, as [{ kind, grade, dog, flash }] with each grade as it was
   logged, read defensively as a hand-edited log could hold anything: tick list routes looked up on the wall,
   endurance grades, a gym session's boulders and its sport climbs (4c as 4+ and
   so on), the loft's routes as the boulder grade a plus is a shade of, a
   circuit logged at a grade as a boulder a lap, and trad grades */
function entryClimbs(logKey, entry){
    let list = value => Array.isArray(value) ? value : [];
    let climbs = [];
    // the nth send of a climb is its nth send in entry.ascents (common/log.js)
    let sent = {};
    let styleOf = key => {
        let marks = entry.ascents && Array.isArray(entry.ascents[key]) ? entry.ascents[key].filter(mark => mark !== "fall") : [];
        sent[key] = (sent[key] || 0) + 1;
        return marks[sent[key] - 1];
    };
    let add = (kind, grade, key) => {
        if(!grade){ return; }
        let climb = { "kind" : kind, "grade" : grade };
        let style = key === undefined ? undefined : styleOf(key);
        if(style === "dog"){ climb.dog = true; }
        if(style === "flash"){ climb.flash = true; }
        climbs.push(climb);
    };
    if(logKey === "gilfordLog"){
        list(entry.climbs).forEach(id => {
            let route = typeof getRoute === "function" ? getRoute(id) : undefined;
            if(route){ add("sport", route.grade, id); }
        });
    } else if(logKey === "enduranceLog"){
        list(entry.grades).forEach(grade => { if(typeof grade === "string"){ add("sport", grade); } });
    } else if(logKey === "boulderLog"){
        list(entry.climbs).forEach(grade => { if(boulderV(grade) !== ""){ add("boulder", grade, grade); } });
        list(entry.sport).forEach(tapped => {
            if(typeof tapped === "string" && typeof ukc !== "undefined"){ add("sport", ukc.sportGrade(tapped), tapped); }
        });
    } else if(logKey === "dansLoftLog"){
        list(entry.climbs).forEach(id => add("boulder", typeof loftBoulderGrade === "function" ? loftBoulderGrade(id) : undefined, id));
    } else if(logKey === "lapTimerLog"){
        if(boulderRung(entry.grade) !== -1){
            for(let lap = 0; lap < Math.floor(Number(entry.laps) || 0); lap++){ add("boulder", entry.grade); }
        }
    } else if(logKey === "tradLog"){
        list(entry.climbs).forEach(grade => { if(tradLadder.includes(grade)){ add("trad", grade, grade); } });
        list(entry.sport).forEach(tapped => { if(typeof tapped === "string" && typeof ukc !== "undefined"){ add("sport", ukc.sportGrade(tapped), tapped); } });
        list(entry.boulders).forEach(grade => { if(boulderV(grade) !== ""){ add("boulder", grade, grade); } });
    }
    return climbs;
}

// The falls in one saved session, as [{ kind, grade, count }], read as entryClimbs() reads its climbs
function entryFalls(logKey, entry){
    let falls = [];
    let falling = entry && entry.falls && typeof entry.falls === "object" ? entry.falls : {};
    Object.keys(falling).forEach(key => {
        let count = Math.floor(Number(falling[key]) || 0);
        if(count <= 0){ return; }
        let one = Object.assign({}, entry, { "climbs" : [], "sport" : [], "boulders" : [], "ascents" : {} });
        if(logKey === "boulderLog"){
            if(boulderV(key) !== ""){ one.climbs = [key]; }
            else { one.sport = [key]; }
        } else if(logKey === "tradLog" && !tradLadder.includes(key)){
            if(boulderV(key) !== ""){ one.boulders = [key]; }
            else { one.sport = [key]; }
        } else {
            one.climbs = [isNaN(Number(key)) ? key : Number(key)];
        }
        entryClimbs(logKey, one).forEach(climb => falls.push({ "kind" : climb.kind, "grade" : climb.grade, "count" : count }));
    });
    return falls;
}

// A chart a kind of climb the session or the last (null for none) has, the last as the line across each bar
function climbFigures(logKey, entry, last, width){
    let now = entryClimbs(logKey, entry);
    let before = last === null ? [] : entryClimbs(logKey, last);
    let fallen = entryFalls(logKey, entry);
    return Object.keys(climbKinds).filter(kind => now.concat(before, fallen).some(climb => climb.kind === kind)).map(kind => {
        let { columns, shown, band, noun, title } = climbKinds[kind];
        let current = now.filter(climb => climb.kind === kind).map(climb => shown(climb.grade));
        let previous = before.filter(climb => climb.kind === kind).map(climb => shown(climb.grade));
        let dogs = now.filter(climb => climb.kind === kind && climb.dog).map(climb => shown(climb.grade));
        let flashes = now.filter(climb => climb.kind === kind && climb.flash).map(climb => shown(climb.grade));
        let falls = fallen.filter(fall => fall.kind === kind);
        let count = (list, grade) => list.filter(each => each === grade).length;
        let fallsAt = grade => falls.filter(fall => shown(fall.grade) === grade).reduce((sum, fall) => sum + fall.count, 0);
        let groups = columns(current.concat(previous, falls.map(fall => shown(fall.grade)))).map(grade => ({
            "label" : gradeName(kind, grade),
            "title" : `${gradeName(kind, grade)}: ${count(current, grade)}` + (count(flashes, grade) > 0 ? `, ${count(flashes, grade)} flashed` : "")
                + (count(dogs, grade) > 0 ? `, ${count(dogs, grade)} dogged` : "")
                + (fallsAt(grade) > 0 ? `, ${plural(fallsAt(grade), "fall")}` : "")
                + (last === null ? "" : `, ${count(previous, grade)} last session`),
            "value" : count(current, grade),
            "dogs" : count(dogs, grade),
            "flashes" : count(flashes, grade),
            "falls" : fallsAt(grade),
            "cls" : band(grade).cls,
            "before" : last === null ? null : count(previous, grade)
        }));
        let total = plural(current.length, noun) + (last === null ? "" : ` · ${previous.length} last session`);
        return `<figure class="summary-figure">
            <figcaption>${title}</figcaption>
            <p class="summary-total">${total}</p>
            ${columnChart(groups, total + ". By grade: " + groups.map(group => group.label + " " + group.value).join(", ") + ".", width)}
            ${last === null ? "" : chartLegend([{ "cls" : "before", "name" : "Last session" }])}
        </figure>`;
    }).join("");
}

/* An SVG on the page as an image, for a canvas to draw: an SVG drawn as an
   image has no stylesheet, so each part's colours and sizes are written onto a
   copy of it. Resolves null if it won't draw. */
var svgImageStyles = ["fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin",
    "font-size", "font-family", "font-weight", "opacity"];

function svgImage(svg){
    let copy = svg.cloneNode(true);
    let shown = svg.querySelectorAll("*");
    copy.querySelectorAll("*").forEach((part, index) => {
        let style = getComputedStyle(shown[index]);
        svgImageStyles.forEach(name => part.setAttribute(name, style.getPropertyValue(name)));
    });
    let box = svg.viewBox.baseVal;
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.setAttribute("width", box.width);
    copy.setAttribute("height", box.height);
    let url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { "type" : "image/svg+xml" }));
    return new Promise(resolve => {
        let image = new Image();
        image.onload = () => {
            URL.revokeObjectURL(url);
            resolve(image);
        };
        image.onerror = () => {
            URL.revokeObjectURL(url);
            resolve(null);
        };
        image.src = url;
    });
}

// To the share sheet where it takes images, a download where it doesn't
function shareImage(canvas, name, event){
    return new Promise(resolve => canvas.toBlob(resolve, "image/png")).then(blob => {
        if(blob === null){ return; }
        let file = new File([blob], name, { "type" : "image/png" });
        if(typeof gtag === "function"){ gtag("event", event, { "app" : document.title }); }
        if(navigator.canShare && navigator.canShare({ "files" : [file] })){
            navigator.share({ "files" : [file], "title" : document.title }).catch(() => {});   // closing the sheet is a rejection too
            return;
        }
        downloadFile(file);
    });
}

function downloadFile(file){
    let link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
