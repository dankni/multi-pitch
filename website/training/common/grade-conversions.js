/* The master grade conversions: every conversion on the site and the clicker comes
   from here, so change a grade here and nowhere else. Data only.
     the training apps  common/grades.js and common/ukc.js
     the main site      website/js/main.js
     the clicker        hardware/clicker/src/grades.h, by npm run generate-clicker-grades
   /climbing-grades/ is written by hand, and test/grade-conversions.test.js checks it.

   In names, the first of a list is how that grade is shown; all of them are read
   back as it. No name belongs to two grades, bar in sport, where the harder has it. */
var gradeConversions = globalThis.gradeConversions = {

    /* Trad, a row per British grade, easiest first. ranges are the conversion table on
       Logs, [easiest, hardest] or one grade; names are within them. D to E1 follow
       /climbing-grades/, E2 to E11 the commonly published tables, and Saxon, Australian (shown
       as Ewbank) and Brazilian Wikipedia's free climbing comparison, checked against IRCRA's. halfStep: guides barely use it, so no tile.
       site is the main site's name for it, and alpine only its filter's. */
    "trad" : [
        { "british" : "M",
          "names" : { "uiaa" : ["I"], "french" : ["2"], "yds" : ["5.2"], "norwegian" : ["2"], "saxon" : ["II"], "australian" : ["7"], "brazilian" : ["II"] } },
        { "british" : "D", "site" : "Diff", "alpine" : "PD-", "tech" : ["3a", "3b"],
          "ranges" : { "uiaa" : ["II", "III"], "french" : ["3a", "3c"], "yds" : ["5.3", "5.4"], "norwegian" : ["2", "4"] },
          "names" : { "uiaa" : ["II"], "french" : ["3a", "3b"], "yds" : ["5.3"], "norwegian" : ["3"], "saxon" : ["III"], "australian" : ["8"], "brazilian" : ["IIsup"] } },
        { "british" : "HD", "halfStep" : true, "names" : {} },
        { "british" : "VD", "site" : "VDiff", "alpine" : "PD", "tech" : ["3b", "3c"],
          "ranges" : { "uiaa" : "III", "french" : ["3c", "4a"], "yds" : ["5.4", "5.5"], "norwegian" : ["4", "4+"] },
          "names" : { "uiaa" : ["III"], "french" : ["3c"], "yds" : ["5.4"], "norwegian" : ["4"], "saxon" : ["IV"], "australian" : ["10"], "brazilian" : ["III"] } },
        { "british" : "HVD", "names" : { "uiaa" : ["III+", "IV-"] } },
        { "british" : "MS", "halfStep" : true, "names" : {} },
        { "british" : "S", "site" : "Sev", "alpine" : "PD+", "tech" : ["3c", "4a"],
          "ranges" : { "uiaa" : ["III", "IV"], "french" : ["4a", "4b"], "yds" : ["5.5", "5.6"], "norwegian" : ["4+", "5-"] },
          "names" : { "uiaa" : ["IV"], "french" : ["4a"], "yds" : ["5.5"], "norwegian" : ["4+"], "saxon" : ["V"], "australian" : ["11", "12"], "brazilian" : ["IIIsup"] } },
        { "british" : "HS", "site" : "HS", "alpine" : "AD-", "tech" : ["3c", "4b"],
          "ranges" : { "uiaa" : ["IV", "V-"], "french" : ["4b", "4c"], "yds" : ["5.6", "5.7"], "norwegian" : ["5-", "5"] },
          "names" : { "uiaa" : ["IV+"], "french" : ["4b"], "yds" : ["5.6"], "norwegian" : ["5-"], "saxon" : ["VI"], "australian" : ["13"], "brazilian" : ["IV"] } },
        { "british" : "MVS", "halfStep" : true, "names" : { "uiaa" : ["V-"] } },
        { "british" : "VS", "site" : "VS", "alpine" : "AD", "tech" : ["4b", "5a"],
          "ranges" : { "uiaa" : ["V-", "V+"], "french" : ["4c", "5b"], "yds" : ["5.7", "5.8"], "norwegian" : ["5", "5+"] },
          "names" : { "uiaa" : ["V"], "french" : ["4c", "5a"], "yds" : ["5.7", "5.8"], "norwegian" : ["5"], "saxon" : ["VIIa"], "australian" : ["14", "15", "16"], "brazilian" : ["IVsup"] } },
        { "british" : "HVS", "site" : "HVS", "alpine" : "D", "tech" : ["4c", "5b"],
          "ranges" : { "uiaa" : ["V+", "VI-"], "french" : ["5b", "5c"], "yds" : ["5.8", "5.10a"], "norwegian" : ["5+", "6-"] },
          "names" : { "uiaa" : ["V+", "VI-"], "french" : ["5b", "5c"], "yds" : ["5.9"], "norwegian" : ["5+"], "saxon" : ["VIIb"], "australian" : ["17"], "brazilian" : ["V"] } },
        { "british" : "E1", "site" : "E1", "alpine" : "TD", "tech" : ["5a", "5c"],
          "ranges" : { "uiaa" : ["VI-", "VI+"], "french" : ["5c", "6a+"], "yds" : ["5.10a", "5.10c"], "norwegian" : ["6-", "6"] },
          "names" : { "uiaa" : ["VI"], "french" : ["6a", "6a+"], "yds" : ["5.10a", "5.10b"], "norwegian" : ["6-"], "saxon" : ["VIIc", "VIIIa"], "australian" : ["18", "19"], "brazilian" : ["Vsup"] } },
        { "british" : "E2", "tech" : "5c",
          "ranges" : { "uiaa" : ["VI+", "VII"], "french" : ["6a+", "6b"], "yds" : ["5.10c", "5.10d"], "norwegian" : "6" },
          "names" : { "uiaa" : ["VI+", "VII-"], "french" : ["6b"], "yds" : ["5.10c", "5.10d"], "norwegian" : ["6"], "saxon" : ["VIIIb"], "australian" : ["20", "21"], "brazilian" : ["VI", "VIsup"] } },
        { "british" : "E3", "tech" : ["5c", "6a"],
          "ranges" : { "uiaa" : ["VII", "VII+"], "french" : ["6b+", "6c"], "yds" : ["5.11a", "5.11b"], "norwegian" : ["6+", "7-"] },
          "names" : { "uiaa" : ["VII", "VII+"], "french" : ["6b+", "6c"], "yds" : ["5.11a", "5.11b"], "norwegian" : ["6+", "7-"], "saxon" : ["VIIIc", "IXa"], "australian" : ["22"], "brazilian" : ["7a", "7b"] } },
        { "british" : "E4", "tech" : "6a",
          "ranges" : { "uiaa" : "VIII-", "french" : ["6c+", "7a"], "yds" : ["5.11c", "5.11d"], "norwegian" : ["7-", "7"] },
          "names" : { "uiaa" : ["VIII-"], "french" : ["6c+", "7a"], "yds" : ["5.11c", "5.11d"], "norwegian" : ["7"], "saxon" : ["IXb"], "australian" : ["23"], "brazilian" : ["7c"] } },
        { "british" : "E5", "tech" : ["6a", "6b"],
          "ranges" : { "uiaa" : ["VIII", "VIII+"], "french" : ["7a+", "7b"], "yds" : ["5.12a", "5.12b"], "norwegian" : ["7+", "8-"] },
          "names" : { "uiaa" : ["VIII"], "french" : ["7a+", "7b"], "yds" : ["5.12a", "5.12b"], "norwegian" : ["7+", "8-"], "saxon" : ["IXc", "Xa"], "australian" : ["24", "25"], "brazilian" : ["8a", "8b"] } },
        { "british" : "E6", "tech" : ["6b", "6c"],
          "ranges" : { "uiaa" : ["VIII+", "IX-"], "french" : ["7b+", "7c"], "yds" : ["5.12c", "5.12d"], "norwegian" : ["8-", "8"] },
          "names" : { "uiaa" : ["VIII+", "IX-"], "french" : ["7b+", "7c"], "yds" : ["5.12c", "5.12d"], "norwegian" : ["8"], "saxon" : ["Xb"], "australian" : ["26", "27"], "brazilian" : ["8c", "9a"] } },
        { "british" : "E7", "tech" : ["6c", "7a"],
          "ranges" : { "uiaa" : ["IX", "IX+"], "french" : ["7c+", "8a"], "yds" : ["5.13a", "5.13b"], "norwegian" : ["8+", "9-"] },
          "names" : { "uiaa" : ["IX", "IX+"], "french" : ["7c+", "8a"], "yds" : ["5.13a", "5.13b"], "norwegian" : ["8+", "9-"], "saxon" : ["Xc", "XIa"], "australian" : ["28", "29"], "brazilian" : ["9b", "9c"] } },
        { "british" : "E8", "tech" : "7a",
          "ranges" : { "uiaa" : ["X-", "X"], "french" : ["8a+", "8b"], "yds" : ["5.13c", "5.13d"], "norwegian" : ["9-", "9"] },
          "names" : { "uiaa" : ["X-", "X"], "french" : ["8a+", "8b"], "yds" : ["5.13c", "5.13d"], "norwegian" : ["9"], "saxon" : ["XIb"], "australian" : ["30", "31"], "brazilian" : ["10a", "10b"] } },
        { "british" : "E9", "tech" : ["7a", "7b"],
          "ranges" : { "uiaa" : ["X+", "XI-"], "french" : ["8b+", "8c"], "yds" : ["5.14a", "5.14b"], "norwegian" : ["9+", "10-"] },
          "names" : { "uiaa" : ["X+", "XI-"], "french" : ["8b+", "8c"], "yds" : ["5.14a", "5.14b"], "norwegian" : ["9+", "10-"], "saxon" : ["XIc", "XIIa"], "australian" : ["32", "33"], "brazilian" : ["10c", "11a"] } },
        { "british" : "E10", "tech" : "7b",
          "ranges" : { "uiaa" : ["XI", "XI+"], "french" : ["8c+", "9a"], "yds" : ["5.14c", "5.14d"], "norwegian" : ["10-", "10"] },
          "names" : { "uiaa" : ["XI"], "french" : ["8c+", "9a"], "yds" : ["5.14c", "5.14d"], "norwegian" : ["10"], "saxon" : ["XIIb", "XIIc"], "australian" : ["34", "35"], "brazilian" : ["11b", "11c"] } },
        { "british" : "E11", "tech" : ["7b", "7c"],
          "ranges" : { "uiaa" : ["XI+", "XII-"], "french" : ["9a+", "9b"], "yds" : ["5.15a", "5.15b"], "norwegian" : ["10", "10+"] },
          "names" : { "uiaa" : ["XI+", "XII-"], "french" : ["9a+", "9b"], "yds" : ["5.15a", "5.15b"], "norwegian" : ["10+"], "saxon" : ["XIIIa"], "australian" : ["36", "37"], "brazilian" : ["12a", "12b"] } }
    ],

    // Sport, a row per French grade
    "sport" : [
        { "french" : "4a",  "names" : { "yds" : ["5.5"],            "uiaa" : ["III", "III+", "IV-"], "australian" : ["12"] } },
        { "french" : "4b",  "names" : { "yds" : ["5.6"],            "uiaa" : ["IV"],        "australian" : ["13"] } },
        { "french" : "4c",  "names" : { "yds" : ["5.7"],            "uiaa" : ["IV+"],       "australian" : ["14"] } },
        { "french" : "5a",  "names" : { "yds" : ["5.8"],            "uiaa" : ["V-"],        "australian" : ["15"] } },
        { "french" : "5b",  "names" : { "yds" : ["5.8"],            "uiaa" : ["V"],         "australian" : ["16"] } },
        { "french" : "5c",  "names" : { "yds" : ["5.9"],            "uiaa" : ["V+", "VI-"], "australian" : ["17"] } },
        { "french" : "6a",  "names" : { "yds" : ["5.10a", "5.10b"], "uiaa" : ["VI"],        "australian" : ["18"] } },
        { "french" : "6a+", "names" : { "yds" : ["5.10c"],          "uiaa" : ["VI+"],       "australian" : ["19"] } },
        { "french" : "6b",  "names" : { "yds" : ["5.10d"],          "uiaa" : ["VII-"],      "australian" : ["20"] } },
        { "french" : "6b+", "names" : { "yds" : ["5.11a"],          "uiaa" : ["VII"],       "australian" : ["21"] } },
        { "french" : "6c",  "names" : { "yds" : ["5.11b"],          "uiaa" : ["VII+"],      "australian" : ["22"] } },
        { "french" : "6c+", "names" : { "yds" : ["5.11c"] } },
        { "french" : "7a",  "names" : { "yds" : ["5.11d"],          "uiaa" : ["VIII-"],     "australian" : ["23"] } },
        { "french" : "7a+", "names" : { "yds" : ["5.12a"],          "uiaa" : ["VIII"],      "australian" : ["24"] } },
        { "french" : "7b",  "names" : { "yds" : ["5.12b"],          "uiaa" : ["VIII+"],     "australian" : ["25"] } },
        { "french" : "7b+", "names" : { "yds" : ["5.12c"],                                  "australian" : ["26"] } },
        { "french" : "7c",  "names" : { "yds" : ["5.12d"],          "uiaa" : ["IX-"],       "australian" : ["27"] } },
        { "french" : "7c+", "names" : { "yds" : ["5.13a"],          "uiaa" : ["IX"],        "australian" : ["28"] } },
        { "french" : "8a",  "names" : { "yds" : ["5.13b"],          "uiaa" : ["IX+"],       "australian" : ["29"] } },
        { "french" : "8a+", "names" : { "yds" : ["5.13c"],          "uiaa" : ["X-"],        "australian" : ["30"] } },
        { "french" : "8b",  "names" : { "yds" : ["5.13d"],          "uiaa" : ["X"],         "australian" : ["31"] } },
        { "french" : "8b+", "names" : { "yds" : ["5.14a"],          "uiaa" : ["X+"],        "australian" : ["32"] } },
        { "french" : "8c",  "names" : { "yds" : ["5.14b"],          "uiaa" : ["XI-"],       "australian" : ["33"] } },
        { "french" : "8c+", "names" : { "yds" : ["5.14c"],                                  "australian" : ["34"] } },
        { "french" : "9a",  "names" : { "yds" : ["5.14d"],          "uiaa" : ["XI"],        "australian" : ["35"] } },
        { "french" : "9a+", "names" : { "yds" : ["5.15a"],          "uiaa" : ["XI+"],       "australian" : ["36"] } },
        { "french" : "9b",  "names" : { "yds" : ["5.15b"],          "uiaa" : ["XII-"],      "australian" : ["37"] } },
        { "french" : "9b+", "names" : { "yds" : ["5.15c"],                                  "australian" : ["38"] } },
        { "french" : "9c",  "names" : { "yds" : ["5.15d"],                                  "australian" : ["39"] } }
    ],

    // A wall's low grades and the ones each stands for, easiest first: shown as the
    // hardest of them, and counted as British by the easiest
    "wall" : { "4" : ["4a", "4b"], "4+" : ["4c"], "5" : ["5a", "5b"], "5+" : ["5c"] },

    // Bouldering, a row per V grade; Font keeps its f, so it can't be read as French sport.
    // A British tech grade on two rows is read back as the easier
    "boulder" : [
        { "v" : "VB",  "font" : ["f3"],          "british" : "3c" },
        { "v" : "V0",  "font" : ["f4", "f4+"],   "british" : "4a" },
        { "v" : "V1",  "font" : ["f5"],          "british" : "4b" },
        { "v" : "V2",  "font" : ["f5+"],         "british" : "4c" },
        { "v" : "V3",  "font" : ["f6A", "f6A+"], "british" : "5a" },
        { "v" : "V4",  "font" : ["f6B", "f6B+"], "british" : "5b" },
        { "v" : "V5",  "font" : ["f6C", "f6C+"], "british" : "5c" },
        { "v" : "V6",  "font" : ["f7A"],         "british" : "6a" },
        { "v" : "V7",  "font" : ["f7A+"],        "british" : "6b" },
        { "v" : "V8",  "font" : ["f7B", "f7B+"], "british" : "6b" },
        { "v" : "V9",  "font" : ["f7C"],         "british" : "6c" },
        { "v" : "V10", "font" : ["f7C+"],        "british" : "7a" },
        { "v" : "V11", "font" : ["f8A"],         "british" : "7a" },
        { "v" : "V12", "font" : ["f8A+"],        "british" : "7b" },
        { "v" : "V13", "font" : ["f8B"],         "british" : "7b" },
        { "v" : "V14", "font" : ["f8B+"],        "british" : "7b" },
        { "v" : "V15", "font" : ["f8C"],         "british" : "7c" },
        { "v" : "V16", "font" : ["f8C+"],        "british" : "7c" },
        { "v" : "V17", "font" : ["f9A"],         "british" : "7c" }
    ]
};
