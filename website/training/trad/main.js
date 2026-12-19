/* A day climbing outside: tap a grade each time you top something out, on the trad
   ladder, the sport one or the bouldering one - the session flow is common/log.js
   and the ladders common/ladder.js. Trad is in `climbs`, as it was before the
   other two were added.

   A session can be merged with the same day in an imported UKC logbook, and the
   two count as one: its time, its note or UKC's, and the trad climbs of whichever
   has more - see common/ukc.js, which also does the import on this app's info
   panel. Unmerged, they are separate sessions. */

/* British grades as a UK crag gives them - the half steps UK guides barely use
   are left off - and roughly the UIAA equivalent, which follows the table ukc.js
   reads UIAA grades back with. Only ever displayed: a session stores the British. */
var grades = [
    { "brit" : "M",   "uiaa" : "II" },
    { "brit" : "D",   "uiaa" : "III" },
    { "brit" : "VD",  "uiaa" : "III+" },
    { "brit" : "HVD", "uiaa" : "IV-" },
    { "brit" : "S",   "uiaa" : "IV" },
    { "brit" : "HS",  "uiaa" : "IV+" },
    { "brit" : "VS",  "uiaa" : "V" },
    { "brit" : "HVS", "uiaa" : "V+" },
    { "brit" : "E1",  "uiaa" : "VI" },
    { "brit" : "E2",  "uiaa" : "VI+" },
    { "brit" : "E3",  "uiaa" : "VII" },
    { "brit" : "E4",  "uiaa" : "VII+" },
    { "brit" : "E5",  "uiaa" : "VIII" },
    { "brit" : "E6",  "uiaa" : "VIII+" },
    { "brit" : "E7",  "uiaa" : "IX" },
    { "brit" : "E8",  "uiaa" : "IX+" },
    { "brit" : "E9",  "uiaa" : "X" },
    { "brit" : "E10", "uiaa" : "X+" },
    { "brit" : "E11", "uiaa" : "XI-" }
].map(row => Object.assign({ "key" : row.brit }, row)).concat(
    [{ "v" : "VB", "font" : "f3" }].concat(boulderGradeTable).map(row => ({ "key" : row.v, "v" : row.v, "font" : row.font, "system" : "hueco" })),
    fontBoulderTable.map(row => ({ "key" : row.font, "v" : row.v, "font" : row.font, "system" : "font" })));

/* Boulders are tapped in V. A session off the clicker can have them in Font, plus
   grades and all, and its ladder is then Font's. */
var openingEntry = null;   // before it is the session
function fontBoulders(){
    let from = openingEntry || session || {};
    return Array.isArray(from.boulders) && from.boulders.some(grade => fontBoulderOrder.includes(grade));
}

var app = {
    "logKey" : "tradLog",
    "currentKey" : "tradCurrent",
    "systemKey" : "tradGradeSystem",
    "timed" : true,   // START to FINISH - the day out, walk in and all
    "fallsKey" : "tradTrackFalls",
    "bouldering" : climb => ladderOf(climb) === "boulder",
    "watchKey" : "tradWatch",
    "clickerKey" : "tradClicker",
    "watch" : ladderWatch,
    "defaultSystem" : "british",
    // M to E3 to start with, as far as E11 - the hardest trad route there is
    "ladders" : {
        "trad" : { "list" : "climbs", "shown" : "shown", "names" : grades.filter(grade => grade.brit).map(grade => grade.brit),
                   "starts" : 11, "noun" : "trad climb", "title" : "Trad", "band" : gradeBands.trad },
        "sport" : { "list" : "sport", "shown" : "sportShown", "names" : gymSportLowSplit.concat(gymSportHigherPlus), "order" : gymSportOrder,
                    "starts" : gymSportLowSplit.concat(gymSportHigherPlus).indexOf("7c") + 1, "noun" : "sport climb", "title" : "Sport", "band" : gradeBands.sport },
        "boulder" : { "list" : "boulders", "shown" : "bouldersShown", get names(){ return fontBoulders() ? fontBoulderOrder : vBoulderOrder; },
                      "order" : vBoulderOrder.flatMap(v => [v, ...fontBoulderTable.filter(row => row.v === v).map(row => row.font)]),
                      get starts(){ return this.names.indexOf(fontBoulders() ? "f7C+" : "V10") + 1; },
                      "noun" : "boulder", "title" : "Bouldering", "band" : gradeBands.boulder }
    },
    "grades" : grades,
    "gradeKey" : "key",
    "systems" : {
        "british" : { "main" : "brit", "also" : ["uiaa"] },
        "uiaa"    : { "main" : "uiaa", "also" : ["brit"] },
        // the boulders' own, whichever is picked
        "hueco"   : { "main" : "v",    "also" : ["font"] },
        "font"    : { "main" : "font", "also" : ["v"] }
    },
    // merged with the day in UKC unless switched off - ukcOff saved only then
    "newSession" : () => Object.assign(ladderSession(), { "ukcOff" : false }),
    "fromEntry" : entry => {
        openingEntry = entry;
        try { return Object.assign(ladderFromEntry(entry), { "ukcOff" : entry.ukcOff === true }); }
        finally { openingEntry = null; }
    },
    // sport and boulders only where there are some
    "toEntry" : from => Object.assign(ladderEntry(from), Object.fromEntries(["sport", "boulder"].filter(name => climbsOn(name, from).length === 0)
        .map(name => [app.ladders[name].list, undefined])), { "ukcOff" : from.ukcOff === true ? true : undefined }),
    "hasClimbs" : ladderHasClimbs,
    "draw" : drawLadder,
    "onLoad" : () => {
        loadGradeSystem();
        drawUkcSummary();
        openUkcFromLink();
    },
    "onOpen" : () => {
        document.getElementById("alsoOnUkc").checked = session.ukcOff !== true;
    },
    "onSaved" : drawUkcSummary,   // a day just said to be on UKC drops out of the UKC count
    "logView" : {
        "key" : "tradLog",
        "order" : byDate,
        "onEdit" : editSession,
        "extra" : () => ukcDays(),
        "describe" : entry => {
            // a UKC day by its hardest climb's name and the crag, as typed into UKC
            if(entry.readOnly){
                return {
                    "title" : entry.summary,
                    "detail" : escapeHtml([entry.hardest, entry.crags, "from UKC"].filter(part => part).join(" · "))
                };
            }
            // merged with the day in UKC, as it counts - see common/ukc.js
            let merge = ukc.session(entry);
            let sport = climbsOn("sport", entry), boulders = climbsOn("boulder", entry);
            let hardest = [hardestGrade("trad", merge.climbs), hardestGrade("sport", sport), hardestGrade("boulder", boulders)].filter(grade => grade !== "");
            return {
                "title" : [merge.climbs.length > 0 || sport.length + boulders.length === 0 ? plural(merge.climbs.length, "trad climb") : "",
                           sport.length > 0 ? plural(sport.length, "sport climb") : "",
                           boulders.length > 0 ? plural(boulders.length, "boulder") : ""].filter(part => part !== "").join(", "),
                "detail" : joinDetail([hardest.length > 0 ? "hardest " + hardest.join(" · ") : "", flashDetail(entry), sessionLength(entry)])
            };
        },
        // a merged session with no note of its own shows UKC's
        "comment" : entry => entry.readOnly ? entry.comment : ukc.session(entry).comment,
        "stats" : log => {
            let total = log.reduce((count, entry) => count + (entry.readOnly ? entry.climbs.length
                : ukc.session(entry).climbs.length + climbsOn("sport", entry).length + climbsOn("boulder", entry).length), 0);
            return `${sessionCount(log)} · ${plural(total, "climb")} logged`;
        }
    }
};

function setAlsoOnUkc(input){
    if(session){
        session.ukcOff = !input.checked;
        keepSession();
    }
}

/* Every day in an imported UKC logbook - trad, sport and bouldering - listed
   read only beside this app's own sessions (ukc.climbs() leaves out the trad
   climbs of a day merged into one). Each is shaped like a session: its grades as climbs, and
   its hardest climb's notes as the note. The id is the date as a negative
   number, which no saved session's can be. */
function ukcDays(){
    let days = {};
    ukc.climbs().forEach(climb => {
        (days[climb.date] = days[climb.date] || []).push(climb);
    });
    return Object.keys(days).map(date => {
        let climbs = days[date];
        let hardest = ukc.hardest(climbs);
        let named = hardest !== null && hardest.name;
        return {
            "id" : -Number(date.replace(/-/g, "")),
            "date" : date,
            "climbs" : climbs.map(climb => climb.grade),
            "summary" : ukc.summary(climbs),
            "rating" : 0,
            "comment" : ukc.note(climbs),
            "hardest" : named ? `hardest ${hardest.name} (${hardest.grade})` : "",
            "crags" : [...new Set(climbs.map(climb => climb.crag).filter(crag => crag))].join(", ")
        };
    });
}

// When the logbook came in and how much of it is here, under the import
function drawUkcSummary(){
    let logbook = ukc.load();
    document.getElementById("ukcStats").hidden = logbook === null;
    if(logbook === null){ return; }
    let days = ukcDays();
    let total = days.reduce((count, day) => count + day.climbs.length, 0);
    document.getElementById("ukcSummary").innerText = `Imported ${logDate(logbook.imported)} · `
        + `${plural(days.length, "day")}, ${plural(total, "climb")}, in the activity log below.`;
}

// The progress page links here as /training/trad/#ukc: straight to the import
function openUkcFromLink(){
    if(location.hash !== "#ukc"){ return; }
    history.replaceState(null, "", location.pathname + location.search);
    openInfoBox();
    document.getElementById("ukcHeading").scrollIntoView();
}
