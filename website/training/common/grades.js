/* Grade conversions, for the gym session's ladder and the progress page's table
   of them. Conversions are approximate and argued over; they are only ever
   displayed - a session stores its grade in one system. */

/* Bouldering in the three systems a UK wall labels in, following the usual UK
   gym tables. Font grades carry their f so a tile can't be read as the French
   sport grade. */
var boulderGradeTable = [
    { "v" : "V0",  "font" : "f4",   "brit" : "4a" },
    { "v" : "V1",  "font" : "f5",   "brit" : "4b" },
    { "v" : "V2",  "font" : "f5+",  "brit" : "4c" },
    { "v" : "V3",  "font" : "f6A",  "brit" : "5a" },
    { "v" : "V4",  "font" : "f6B",  "brit" : "5b" },
    { "v" : "V5",  "font" : "f6C",  "brit" : "5c" },
    { "v" : "V6",  "font" : "f7A",  "brit" : "6a" },
    { "v" : "V7",  "font" : "f7A+", "brit" : "6b" },
    { "v" : "V8",  "font" : "f7B",  "brit" : "6b" },
    { "v" : "V9",  "font" : "f7C",  "brit" : "6c" },
    { "v" : "V10", "font" : "f7C+", "brit" : "7a" },
    { "v" : "V11", "font" : "f8A",  "brit" : "7a" },
    { "v" : "V12", "font" : "f8A+", "brit" : "7b" },
    { "v" : "V13", "font" : "f8B",  "brit" : "7b" },
    { "v" : "V14", "font" : "f8B+", "brit" : "7b" },
    { "v" : "V15", "font" : "f8C",  "brit" : "7c" },
    { "v" : "V16", "font" : "f8C+", "brit" : "7c" },
    { "v" : "V17", "font" : "f9A",  "brit" : "7c" }
];

/* Font one grade at a time, its plus grades too, each with the V grade it counts
   as - two Font grades can share one. A boulder is kept in whichever it was
   logged in. */
var fontBoulderTable = [
    { "font" : "f3",   "v" : "VB" },
    { "font" : "f4",   "v" : "V0" },
    { "font" : "f4+",  "v" : "V0" },
    { "font" : "f5",   "v" : "V1" },
    { "font" : "f5+",  "v" : "V2" },
    { "font" : "f6A",  "v" : "V3" },
    { "font" : "f6A+", "v" : "V3" },
    { "font" : "f6B",  "v" : "V4" },
    { "font" : "f6B+", "v" : "V4" },
    { "font" : "f6C",  "v" : "V5" },
    { "font" : "f6C+", "v" : "V5" },
    { "font" : "f7A",  "v" : "V6" },
    { "font" : "f7A+", "v" : "V7" },
    { "font" : "f7B",  "v" : "V8" },
    { "font" : "f7B+", "v" : "V8" },
    { "font" : "f7C",  "v" : "V9" },
    { "font" : "f7C+", "v" : "V10" },
    { "font" : "f8A",  "v" : "V11" },
    { "font" : "f8A+", "v" : "V12" },
    { "font" : "f8B",  "v" : "V13" },
    { "font" : "f8B+", "v" : "V14" },
    { "font" : "f8C",  "v" : "V15" },
    { "font" : "f8C+", "v" : "V16" },
    { "font" : "f9A",  "v" : "V17" }
];
var fontBoulderOrder = fontBoulderTable.map(row => row.font);
var vBoulderOrder = ["VB"].concat(boulderGradeTable.map(row => row.v));

// A boulder grade as V, however it was logged - f6B+ is V4 - or "" for neither
function boulderV(grade){
    if(vBoulderOrder.includes(grade)){ return grade; }
    let row = fontBoulderTable.find(each => each.font === grade);
    return row ? row.v : "";
}

// And as Font: a V grade as the first Font grade that counts as it
function boulderFont(grade){
    if(fontBoulderOrder.includes(grade)){ return grade; }
    let row = fontBoulderTable.find(each => each.v === grade);
    return row ? row.font : "";
}

// V0 as 0 and so on, VB -1, anything else -2: to compare boulders logged in either
function boulderNumber(grade){
    let v = boulderV(grade);
    return v === "" ? -2 : v === "VB" ? -1 : Number(v.slice(1));
}

/* The gym session's sport ladder: French, as a UK wall labels its routes, and
   all on the progress page's sport ladder. With "split out low grades" on, 4 to
   5+ are 4a to 5c, as the chart counts them - see ukc.sportGrade. "Show plus
   grades" adds 6a+ after 6a and so on; there is no 9c+. */
var gymSportLow = ["4", "4+", "5", "5+"];
var gymSportLowSplit = ["4a", "4b", "4c", "5a", "5b", "5c"];
var gymSportHigher = ["6a", "6b", "6c", "7a", "7b", "7c", "8a", "8b", "8c", "9a", "9b", "9c"];
var gymSportHigherPlus = gymSportHigher.flatMap(grade => grade === "9c" ? [grade] : [grade, grade + "+"]);
// all of them in one order, to find the hardest of a session with any in it
var gymSportOrder = ["4", "4a", "4b", "4+", "4c", "5", "5a", "5b", "5+", "5c"].concat(gymSportHigherPlus);

/* Routes, a row per British adjectival grade, each other system as the range
   it spans - [easiest, hardest], or one grade. D to E2 are the table on
   /climbing-grades/ (its E2 row stops at the table's end, so E2's harder end is
   the published tables'); E3 to E11 follow the commonly published tables. */
var routeGradeTable = [
    { "uk" : "D",   "tech" : ["3a", "3b"], "uiaa" : ["II", "III"],     "french" : ["3a", "3c"],   "yds" : ["5.3", "5.4"],     "nordic" : ["2", "4"] },
    { "uk" : "VD",  "tech" : ["3b", "3c"], "uiaa" : "III",             "french" : ["3c", "4a"],   "yds" : ["5.4", "5.5"],     "nordic" : ["4", "4+"] },
    { "uk" : "S",   "tech" : ["3c", "4a"], "uiaa" : ["III", "IV"],     "french" : ["4a", "4b"],   "yds" : ["5.5", "5.6"],     "nordic" : ["4+", "5-"] },
    { "uk" : "HS",  "tech" : ["3c", "4b"], "uiaa" : ["IV", "V-"],      "french" : ["4b", "4c"],   "yds" : ["5.6", "5.7"],     "nordic" : ["5-", "5"] },
    { "uk" : "VS",  "tech" : ["4b", "5a"], "uiaa" : ["V-", "V+"],      "french" : ["4c", "5b"],   "yds" : ["5.7", "5.8"],     "nordic" : ["5", "5+"] },
    { "uk" : "HVS", "tech" : ["4c", "5b"], "uiaa" : ["V+", "VI-"],     "french" : ["5b", "5c"],   "yds" : ["5.8", "5.10a"],   "nordic" : ["5+", "6-"] },
    { "uk" : "E1",  "tech" : ["5a", "5c"], "uiaa" : ["VI-", "VI+"],    "french" : ["5c", "6a+"],  "yds" : ["5.10a", "5.10c"], "nordic" : ["6-", "6"] },
    { "uk" : "E2",  "tech" : "5c",         "uiaa" : ["VI+", "VII"],    "french" : ["6a+", "6b"],  "yds" : ["5.10c", "5.10d"], "nordic" : "6" },
    { "uk" : "E3",  "tech" : ["5c", "6a"], "uiaa" : ["VII", "VII+"],   "french" : ["6b+", "6c"],  "yds" : ["5.11a", "5.11b"], "nordic" : ["6+", "7-"] },
    { "uk" : "E4",  "tech" : "6a",         "uiaa" : "VIII-",           "french" : ["6c+", "7a"],  "yds" : ["5.11c", "5.11d"], "nordic" : ["7-", "7"] },
    { "uk" : "E5",  "tech" : ["6a", "6b"], "uiaa" : ["VIII", "VIII+"], "french" : ["7a+", "7b"],  "yds" : ["5.12a", "5.12b"], "nordic" : ["7+", "8-"] },
    { "uk" : "E6",  "tech" : ["6b", "6c"], "uiaa" : ["VIII+", "IX-"],  "french" : ["7b+", "7c"],  "yds" : ["5.12c", "5.12d"], "nordic" : ["8-", "8"] },
    { "uk" : "E7",  "tech" : ["6c", "7a"], "uiaa" : ["IX", "IX+"],     "french" : ["7c+", "8a"],  "yds" : ["5.13a", "5.13b"], "nordic" : ["8+", "9-"] },
    { "uk" : "E8",  "tech" : "7a",         "uiaa" : ["X-", "X"],       "french" : ["8a+", "8b"],  "yds" : ["5.13c", "5.13d"], "nordic" : ["9-", "9"] },
    { "uk" : "E9",  "tech" : ["7a", "7b"], "uiaa" : ["X+", "XI-"],     "french" : ["8b+", "8c"],  "yds" : ["5.14a", "5.14b"], "nordic" : ["9+", "10-"] },
    { "uk" : "E10", "tech" : "7b",         "uiaa" : ["XI", "XI+"],     "french" : ["8c+", "9a"],  "yds" : ["5.14c", "5.14d"], "nordic" : ["10-", "10"] },
    { "uk" : "E11", "tech" : ["7b", "7c"], "uiaa" : ["XI+", "XII-"],   "french" : ["9a+", "9b"],  "yds" : ["5.15a", "5.15b"], "nordic" : ["10", "10+"] }
];

// easiest first
var tradLadder = ["M", "D", "HD", "VD", "HVD", "MS", "S", "HS", "MVS", "VS", "HVS",
    "E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8", "E9", "E10", "E11"];
var sportLadder = ["4", "4+", "5", "5+", "6a", "6a+", "6b", "6b+", "6c", "6c+",
    "7a", "7a+", "7b", "7b+", "7c", "7c+", "8a", "8a+", "8b", "8b+", "8c", "8c+",
    "9a", "9a+", "9b", "9b+", "9c"];

/* The system each kind of grade is shown in, picked on the Profile page. Only ever
   how a grade reads: a climb is kept in the one it was logged in. */

// British to UIAA, roughly, for the Outside app's tiles too
var tradUiaa = { "M" : "II", "D" : "III", "VD" : "III+", "HVD" : "IV-", "S" : "IV", "HS" : "IV+", "MVS" : "V-", "VS" : "V", "HVS" : "V+",
    "E1" : "VI", "E2" : "VI+", "E3" : "VII", "E4" : "VII+", "E5" : "VIII", "E6" : "VIII+", "E7" : "IX", "E8" : "IX+", "E9" : "X", "E10" : "X+", "E11" : "XI-" };

// French to YDS: a grade each from 6a up, in line with routeGradeTable
var sportYds = { "4" : "5.6", "4a" : "5.5", "4b" : "5.6", "4c" : "5.7", "4+" : "5.7", "5" : "5.8", "5a" : "5.8", "5b" : "5.8", "5c" : "5.9", "5+" : "5.9",
    "6a" : "5.10b", "6a+" : "5.10c", "6b" : "5.10d", "6b+" : "5.11a", "6c" : "5.11b", "6c+" : "5.11c", "7a" : "5.11d", "7a+" : "5.12a",
    "7b" : "5.12b", "7b+" : "5.12c", "7c" : "5.12d", "7c+" : "5.13a", "8a" : "5.13b", "8a+" : "5.13c", "8b" : "5.13d", "8b+" : "5.14a",
    "8c" : "5.14b", "8c+" : "5.14c", "9a" : "5.14d", "9a+" : "5.15a", "9b" : "5.15b", "9b+" : "5.15c", "9c" : "5.15d" };

// standard is the one until another is picked
var gradeChoices = {
    "boulder" : { "key" : "progressBoulderGrades", "title" : "Bouldering", "standard" : "hueco", "systems" : { "font" : "Font", "hueco" : "Hueco (V)" } },
    "sport"   : { "key" : "sportGradeSystem", "title" : "Sport", "standard" : "french", "systems" : { "french" : "French", "yds" : "YDS" } },
    "trad"    : { "key" : "tradGradeSystem", "title" : "Trad", "standard" : "british", "systems" : { "british" : "British", "uiaa" : "UIAA" } }
};

function gradeChoice(kind){
    let { key, systems, standard } = gradeChoices[kind];
    let saved = localStorage.getItem(key);
    return systems[saved] ? saved : standard;
}

function keepGradeChoice(kind, system){
    try { localStorage.setItem(gradeChoices[kind].key, system); } catch(err){ /* only a preference */ }
    if(typeof syncSoon === "function"){ syncSoon(); }
}

// A route's grade in the system picked; a boulder's is converted by boulderChartGrade()
function gradeName(kind, grade){
    if(kind === "sport" && gradeChoice("sport") === "yds"){ return sportYds[grade] || grade; }
    if(kind === "trad" && gradeChoice("trad") === "uiaa"){ return tradUiaa[grade] || grade; }
    return grade;
}

// Rows for a ladder's app.grades, none in French, which needs no other name
function sportGradeRows(){
    return gradeChoice("sport") === "yds" ? gymSportOrder.map(grade => ({ "key" : grade, "french" : grade, "yds" : sportYds[grade], "system" : "yds" })) : [];
}

// data-change names what the page does with the pick
function gradePicker(kind, legend, change){
    let { systems } = gradeChoices[kind];
    let picked = gradeChoice(kind);
    return `<fieldset class="setting-group">
        <legend>${legend}</legend>
        <div class="picker" role="radiogroup" aria-label="${legend}">${Object.keys(systems).map(system => `
            <input type="radio" name="${kind}ChartGrades" class="nice-radios" id="${kind}ChartGrades-${system}" value="${system}" data-kind="${kind}" data-change="${change}"${system === picked ? " checked" : ""} />
            <label for="${kind}ChartGrades-${system}">${systems[system]}</label>`).join("")}
        </div>
    </fieldset>`;
}

// A grade's colour band. Trad is banded on its own terms, not lined up with sport.
var gradeBands = (function(){
    const bands = [
        { "cls" : "band-easy",   "name" : "Easy" },
        { "cls" : "band-medium", "name" : "Medium" },
        { "cls" : "band-hard",   "name" : "Hard" },
        { "cls" : "band-vhard",  "name" : "Very hard" }
    ];

    function boulder(grade){
        let rung = boulderNumber(grade);
        return bands[rung >= 8 ? 3 : rung >= 5 ? 2 : rung >= 3 ? 1 : 0];
    }

    // off the ladder counts as very hard, except a gym's split 4a to 5c
    function sport(grade){
        if(/^[3-5][abc]?\+?$/.test(grade)){ return bands[0]; }
        let rung = sportLadder.indexOf(grade);
        if(rung === -1 || rung >= sportLadder.indexOf("7b")){ return bands[3]; }
        return bands[rung >= sportLadder.indexOf("6c") ? 2 : rung >= sportLadder.indexOf("6a") ? 1 : 0];
    }

    function trad(grade){
        let rung = tradLadder.indexOf(grade);
        return bands[rung >= tradLadder.indexOf("E4") ? 3 : rung >= tradLadder.indexOf("E1") ? 2
            : rung >= tradLadder.indexOf("MVS") ? 1 : 0];
    }

    return { "bands" : bands, "boulder" : boulder, "sport" : sport, "trad" : trad };
})();
