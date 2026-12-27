// START
window.performance.mark('start-js-read');

/**
 IMPORTS
 **/
import { loadWeather, weatherUpToDateCheck, updateWeatherOnHP, generateWeatherScore, fullWeatherForOneClimb, updateSpecificClimbCurrentWeather, dayKeyForOffset, FORECAST_DAY_OFFSETS } from "./modules/getWeather.js";
import { climbCard, getRouteTopo } from "/components/climbCard.js";
import { returnClimbURL } from "./modules/convertNameToURL.js";
import { openLightBox } from "./modules/lightbox.js";
import "/training/common/grade-conversions.js";
import { drawTopo, fitScale, loadTopoImages, helpers as topoHelpers } from "./modules/topoDraw.js";

/**
 GLOBAL VARIABLES
 **/
const rootProject = '/'; // adjust per enviroment 
var climbsData;
let topoData = null;
let topoClimbId = null; // which climb topoData belongs to, so card changes force a reload

var historyData = {"page": window.location.pathname}; // push state
var dataSavingMode = false;
var geoLocationSupport = false;
var userLat = null;
var userLon = null;
if ("connection" in navigator) {
    if (navigator.connection.saveData === true) {
        // if the device supports data saving this takes the value (true or false)
        // climbCard.js then doesn't loads high pixel density images (ie. larger files)
        dataSavingMode = navigator.connection.saveData;
    }
}
if ("geolocation" in navigator) {
    geoLocationSupport = true;
}
// each climb's dataGrade, 1 to 7, is one of the graded rows with a name for this site: Diff to E1
const siteGrades = globalThis.gradeConversions.trad.filter(row => row.site);
const gradeMapping = (title, name) => Object.assign({ title }, ...siteGrades.map((row, i) => ({ [i + 1]: name(row) })));
const gradeMappings = {
    'BAS': gradeMapping('British Adjectival System', row => row.site),
    'UIAA': gradeMapping('Union Internationale des Associations d\'Alpinisme', row => row.names.uiaa[0]),
    'YDS': gradeMapping('Yosemite Decimal System', row => row.names.yds[0]),
    'FS': gradeMapping('French Sport', row => row.names.french[0]),
    'N': gradeMapping('Norwegian', row => row.names.norwegian[0]),
    'ALP': gradeMapping('French Alpine Grades', row => row.alpine)
};
if (!"content" in document.createElement("template") && document.getElementById('ie-warn')) {
    // browser does not support <template> element
    document.getElementById('ie-warn').setAttribute('style', 'display:block;');
}

/**
 * DARK MODE TOGGLE
 * The saved theme is applied before first paint by an inline snippet in each
 * page's <head>; this wires up the existing footer button and handles switching.
 **/
(function initThemeToggle() {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initThemeToggle);
        return;
    }

    const button = document.querySelector('.theme-toggle');
    if (!button) { return; }

    const isDark = () => document.documentElement.getAttribute('data-theme') === 'dark';

    const reflectTheme = function () {
        const isDarkTheme = isDark();
        button.setAttribute('aria-pressed', String(isDarkTheme));
        button.setAttribute('aria-label', isDarkTheme ? 'Switch to light theme' : 'Switch to dark theme');
        const themeColorMeta = document.querySelector('meta[name="theme-color"]');
        if (themeColorMeta) {
            themeColorMeta.setAttribute('content', isDarkTheme ? '#121821' : '#ffffff');
        }
    };

    button.addEventListener('click', function () {
        const next = isDark() ? 'light' : 'dark';
        if (next === 'dark') {
            document.documentElement.setAttribute('data-theme', 'dark');
        } else {
            document.documentElement.removeAttribute('data-theme');
        }
        try { localStorage.setItem('theme', next); } catch (e) { /* storage unavailable */ }
        reflectTheme();
    });

    reflectTheme();

    // Follow live OS theme changes while the visitor has not made an
    // explicit choice (theme-init.js applies the same precedence on load).
    if (window.matchMedia) {
        const osPreference = window.matchMedia('(prefers-color-scheme: dark)');
        const followOs = function (e) {
            let stored = null;
            try { stored = localStorage.getItem('theme'); } catch (err) { /* storage unavailable */ }
            if (stored) { return; }
            if (e.matches) {
                document.documentElement.setAttribute('data-theme', 'dark');
            } else {
                document.documentElement.removeAttribute('data-theme');
            }
            reflectTheme();
        };
        if (typeof osPreference.addEventListener === 'function') {
            osPreference.addEventListener('change', followOs);
        } else if (typeof osPreference.addListener === 'function') {
            osPreference.addListener(followOs); // older Safari
        }
    }
})();
var webPsupport = (function() {
    var webP = new Image();
    webP.onload = WebP.onerror = function () {
      callback(webP.height == 2);
    };
    webP.src = 'data:image/webp;base64,UklGRjoAAABXRUJQVlA4IC4AAACyAgCdASoCAAIALmk0mk0iIiIiIgBoSygABc6WWgAA/veff/0PP8bA//LwYAAA';
});

/**
 * SET THE climbsData VARIABLE BUT USE localStorage FIRST
 **/
window.getOnlineClimbsData = async (set) => {
    try{
        const response = await fetch('/data/data.json', {cache: "no-cache"});
        if(set === true){
            climbsData = await response.json();
            window.performance.mark('data.json-from-server');
            localStorage.setItem('climbsData', JSON.stringify(climbsData));
            // if the DOM is not ready add an event listener to launch init, otherwise just launch it. 
            document.readyState == 'loading' ? document.addEventListener('DOMContentLoaded', init()) : init();
        } else {
            let serverClimbsData = await response.json();
            if(serverClimbsData.lastUpdate > climbsData.lastUpdate){
                climbsData = serverClimbsData;
                localStorage.setItem('climbsData', JSON.stringify(climbsData));
                document.readyState == 'loading' ? document.addEventListener('DOMContentLoaded', init()) : init();
            }
        }
    } catch (e){
        console.log(e);
    }
};
if(localStorage.getItem('climbsData')){
    climbsData = JSON.parse(localStorage.getItem('climbsData'));
    window.addEventListener('load', (event) => {
        init();
        getOnlineClimbsData(false);
    });
} else {
    getOnlineClimbsData(true);
}
    
/**
GA TRACKING HELPER
**/
window.trackGA = function(category, action, label, value = 0) {
    try{
        // gtag (GA4) - the old ga()/analytics.js API was never loaded, so
        // event tracking had been silently dead for years
        gtag('event', action, { event_category: category, event_label: label, value: value });
    }
    catch (e) {
        // console.log("failed to track event" + e);
    }
};

/**
 THE SLIDER FUNCTION FOR FILTERS
 **/
(function () { // self executing anonymous function
    const ranges = ['grade', 'height', 'approach'];
    ranges.forEach((type) =>{
        const rangeInput = document.querySelectorAll("." + type + "-range-input input");
        rangeInput.forEach((input) => {
            input.addEventListener("input", (e) => {
                if(rangeInput[0].value === rangeInput[0].max ){
                    rangeInput[0].style.zIndex = "2"; 
                    rangeInput[1].style.zIndex = "1";
                } else {
                    rangeInput[1].style.zIndex = "2";
                    rangeInput[0].style.zIndex = "1";
                }
                showVal(type);
            });
        })
    });
})();

/**
 SHOW THE CURRENT VALUE OF THE SLIDERS
 **/
window.showVal = function(field) {

    window.gradePreference = 'BAS'; //default and global

    let val1 = parseInt(document.getElementById(field + 'Range1').value);
    let val2 = parseInt(document.getElementById(field + 'Range2').value);

    let lowerValue = val1 < val2 ? val1 : val2;
    let higherValue = val2 >= val1 ? val2 : val1;

    if(localStorage.getItem('gradePreference')){
       gradePreference = localStorage.getItem('gradePreference');
       document.getElementById('gradeSys').title = gradeMappings[gradePreference].title;
       document.getElementById('gradeSys').textContent = gradePreference;
    }

    if (field === 'grade') {
        lowerValue = gradeMappings[gradePreference][parseInt(lowerValue)];
        higherValue = gradeMappings[gradePreference][parseInt(higherValue)];
    }
    document.getElementById(field + "1").innerHTML = lowerValue;
    document.getElementById(field + "2").innerHTML = higherValue;
    filterCards();
};

/**
 UPDATE WHICH COL TO HIGHLIGHT IN GRADE CONVERSION TABLE
 **/
window.updateTableHighlight = function(){
    if(document.getElementById('gradeTable')){
        const tableData = document.getElementsByTagName('td');
        gradePreference = localStorage.getItem('gradePreference');
        for(let i=0; i < tableData.length; i++){
            if(tableData[i].classList.contains(gradePreference)){
                if(tableData[i].classList.contains('active')){
                    // has right class
                } else {
                    tableData[i].classList.add('active');
                }
            } else if(tableData[i].classList.contains('active')){
                tableData[i].classList.remove('active');
            }
        } 
    }  
};

/**
 UPDATE THE USERS GRADE Preference
 **/
window.updateGradePref = function() {
    const radios = document.querySelectorAll('input[type=radio][name=gradeChanger]');
    const descriptions = document.getElementsByClassName('gradeDes');
    for (let j=0; j < descriptions.length; j++) {
        descriptions[j].style.display = 'none';
    }

    for (let i=0; i < radios.length; i++) {
        if (radios[i].checked) { 
            localStorage.setItem('gradePreference', radios[i].value); 
            showVal('grade');
            if(document.getElementById(radios[i].value)){
                document.getElementById(radios[i].value).style.display = 'block';
            }
            trackGA('gradeConversion', "changed grade", radios[i].value);
            break;
        }
    }
    // update table highlighting
    updateTableHighlight();
    updateListingGrades();
};

/**
 UPDATE THE LISTED GRADES TO MATCH GRADE Preference
 **/
window.updateListingGrades = function(){
    let cards = document.getElementsByClassName('card');
    for(let i = 0; i < cards.length; i++){
        let climb = climbsData.climbs.find(climb => climb.id === parseInt(cards[i].id));
        let answer = gradeToShow(climb, localStorage.getItem('gradePreference'));
        let card = document.getElementById(climb.id);
        function updateHTML(gradeTxt, conTxt, abbrEl, abbrTitle){
            card.querySelector('.card-body .gradeTxt').innerHTML = gradeTxt;
            card.querySelector('.card-body .convTxt').innerHTML = conTxt;
            card.querySelector('.card-body abbr').innerHTML = abbrEl;
            card.querySelector('.card-body abbr').title = abbrTitle;
        }
        if(localStorage.getItem('useConverted')){
            if(answer.converted == 'Converted '){
                updateHTML(answer.grade, "Converted Grade:", localStorage.getItem('gradePreference'), gradeMappings[localStorage.getItem('gradePreference')].title);
            } else {
                updateHTML(answer.grade, "Grade:", climb.gradeSys, gradeMappings[climb.gradeSys].title);
            }
        } else {
            updateHTML(climb.originalGrade, "Grade:", climb.gradeSys, gradeMappings[climb.gradeSys].title);
        }
    }
};

/**
 SET IF THE USER WANTS TO SHOW CONVERTED OR ORIGINAL GRADES
 **/
window.toggleUseConverted = function(){
    if(document.getElementById('useConverted').checked === true){
        trackGA('gradeConversion', "toogle use converted", 'on');
        localStorage.setItem('useConverted', true);
        updateListingGrades();
    } else {
        localStorage.removeItem('useConverted');
        trackGA('gradeConversion', "toogle use converted", 'off');
        updateListingGrades();
    }
};

/**
 FUNCTION TO GET FILTER VALUES FROM HTML 
 **/
window.getFilters = function(){
    let filters = {
        "height" :   { "low" : 50, "high" : 720 },
        "grade" :    { "low" : 1,  "high" : 7   },
        "approach" : { "low" : 0,  "high" : 200  }
    };
    const keys = Object.keys(filters);
    for(let i = 0; i < keys.length; i++){
        let val1 = parseInt(document.getElementById(keys[i] + 'Range1').value);
        let val2 = parseInt(document.getElementById(keys[i] + 'Range2').value);
        
        if(val1 < val2) {
            filters[keys[i]].low = val1;
            filters[keys[i]].high = val2;
        } else {
            filters[keys[i]].low = val2;
            filters[keys[i]].high = val1;
        }
    }
    return filters;
};


/**
 A FUNCTION TO FILTER THE CARD BY THE USERS SELECTION
 **/
window.filterCards = function() {

    let resultCount = 0;
    let filters = getFilters();
    let cards = document.getElementsByClassName('card');

    for (let i = 0; i < cards.length; i++) {
        let dataGrade = cards[i].getAttribute('data-grade');
        let dataHeight = cards[i].getAttribute('data-height');
        let dataApproach = cards[i].getAttribute('data-approach');
        let clash = 0;
        let advancedLabels = document.getElementsByClassName('advancedLabel');

        for(let j = 0; j < advancedLabels.length; j++){
          let title = advancedLabels[j].getAttribute('for');
          if(document.getElementById(title).checked === false && cards[i].getAttribute('data-' + title) === '1'){
              clash += 1; break;
          } else {
            clash += 0;
          }
        }

        if (
            parseInt(dataGrade) >= filters.grade.low
            && parseInt(dataGrade) <= filters.grade.high
            && parseInt(dataHeight) >= filters.height.low
            && parseInt(dataHeight) <= filters.height.high
            && parseInt(dataApproach) >= filters.approach.low
            && parseInt(dataApproach) <= filters.approach.high
            && clash < 1
        ) {
            cards[i].style.display = "block";
            resultCount += 1;
        } else {
            cards[i].style.display = "none";
        }
    }

    if (resultCount === 0) {
        document.getElementById('noResults').style.display = 'block';
    } else {
        document.getElementById('noResults').style.display = 'none';
    }
    updateTotalCount();
};

window.toggleFilters = function(){
    let advancedFilters = document.getElementById('advancedFilters');
    let filterArrow = document.getElementById('filterArrow');
    let filterToggle = document.querySelector('.filter-toggle');
    if(advancedFilters.style.display === 'flex'){
        advancedFilters.style.display = 'none';
        localStorage.setItem('showFilters', false);
        filterArrow.style.rotate = '0deg';
        filterToggle?.setAttribute('aria-expanded', 'false');
    } else {
        advancedFilters.style.display = 'flex';
        document.getElementById('abseil').focus(); // keyboard acessibility
        localStorage.setItem('showFilters', true);
        filterArrow.style.rotate = '180deg';
        filterToggle?.setAttribute('aria-expanded', 'true');
    }
};

window.saveFilter = function() {
    let filter = getFilters();

    let advancedLabels = document.getElementsByClassName('advancedLabel');
    for(let j = 0; j < advancedLabels.length; j++){
        let title = advancedLabels[j].getAttribute('for');
        let value = document.getElementById(title).checked;
        filter[title] = value; 
    }
    localStorage.setItem('filters', JSON.stringify(filter));
};

window.trackFilter = function(filterType){
    let lastUpdate = document.getElementById("lastUpdate");
    lastUpdate.innerHTML = new Date().getTime();
    setTimeout(function(){
        if (parseInt(lastUpdate.innerHTML) + 1999 < new Date().getTime()){
            let filters = getFilters();
            let label = `G = ${filters.grade.low},${filters.grade.high} | H = ${filters.height.low},${filters.height.high} | A = ${filters.approach.low},${filters.approach.high}`;
            saveFilter();
            trackGA('sort-and-filter', filterType + '-filter', label, 0);
        }
    }, 2000);
};

/**
 FUNCTION TO SORT MULTIDIMENSIONAL ARRAYS
 **/
if (typeof helper === 'undefined') {
    var helper = {};
}

helper.arr = {

    // param {array} [arr] Source array
    // param {array} [columns] List of columns to sort
    // param {array} [order_by] List of directions (ASC, DESC)
    // returns {array}

    multisort: function (arr, columns, order_by) {
        

        if(columns[0] === 'lastUpdate'){
            for(let i = 0; i < arr.length; i++){
                if(isNaN(arr[i].lastUpdate)){ // if its not a number convert it, if it is, its been converted already
                    arr[i].lastUpdate = Date.parse(arr[i].lastUpdate); // this is converting climbsData to timestamp
                }
            }
        }
        if (typeof columns === 'undefined') {
            columns = [];
            for (x = 0; x < arr[0].length; x++) {
                columns.push(x);
            }
        }
        if (typeof order_by === 'undefined') {
            order_by = [];
            for (x = 0; x < arr[0].length; x++) {
                order_by.push('ASC');
            }
        }

        function multisort_recursive(a, b, columns, order_by, index) {
            var direction = order_by[index] === 'DESC' ? 1 : 0;
            var is_numeric = !isNaN(a[columns[index]] - b[columns[index]]);
            var x = is_numeric ? a[columns[index]] : a[columns[index]].toLowerCase();
            var y = is_numeric ? b[columns[index]] : b[columns[index]].toLowerCase();        

            if (!is_numeric) {
                x = helper.string.to_ascii(a[columns[index]].toLowerCase(), -1),
                y = helper.string.to_ascii(b[columns[index]].toLowerCase(), -1);
            }
            if (x < y) {
                return direction === 0 ? -1 : 1;
            }
            if (x === y) {
                return columns.length - 1 > index ? multisort_recursive(a, b, columns, order_by, index + 1) : 0;
            }
            return direction === 0 ? 1 : -1;
        }

        return arr.sort(function (a, b) {
            return multisort_recursive(a, b, columns, order_by, 0);
        });
    }
};

/**
 GET GRADE TO SHOW BASED ON ClimbID & PREFFERED GRADE
 **/
 window.gradeToShow = function(climb, sys){
    let answer = {'converted' : '', 'grade': 'tbc', 'sys' : sys};
    if ((climb.gradeSys === sys) || (localStorage.getItem('useConverted') != 'true')) {  // The grade pref matches original grade
        answer.grade = '' + climb.originalGrade;
        answer.sys = climb.gradeSys;
        return answer;
    }
    if (sys === 'BAS') {                                        // British grade pref, use manual conversions
        answer.grade = climb.tradGrade + ' ' + climb.techGrade;
        answer.converted = 'Converted ';
        return answer;
    } else {                                                    // Use dataGrade number to convert
        answer.grade = '' + gradeMappings[sys][climb.dataGrade];
        answer.converted = 'Converted ';
        return answer;
    } 
};

/**
 PUBLISH THE FRONT OF THE CARDS
 **/
window.publishCards = async function(climbsArr) {
    const boolToNumber = function (value){
        value === "true" || value === "1" || value === true || value === 1 ? value = 1 : value = "";
        return value;
    }
    const cardTemplateHTML = document.querySelector("#climb-card-template").innerHTML;

    function fillCardTemplate(cardTemplateHTML, data) {
        return cardTemplateHTML.replace(/{{(.*?)}}/g, (match, key) => data[key.trim()] ?? '');
    }

    for (let i = 0; i < climbsArr.length; i++) {
        if (climbsArr[i].status === 'publish') {
            let status = "";
            let icon = "heart-empty";
            let saved = 0;
            let unsaved = 1;
            let done = 0
            if(localStorage.getItem('wishlist')){
                try{
                    let wishlist = JSON.parse(localStorage.getItem('wishlist'));
                    status = wishlist[climbsArr[i].id];
                    if(status === "done"){ 
                        icon = "ok"; 
                        done = 1;
                        saved = 0;
                        unsaved = 0; 
                    }
                    else if (status === "wished") { 
                        icon = "heart"; 
                        saved = 1;
                        unsaved = 0;
                        done =0;
                    }
                } catch (e) {
                    // useful catch for currupt JSON
                    localStorage.removeItem('wishlist');
                    console.log("Problem with wishlist in local storage. Whole wishlist removed" + e);
                }
            }
        
            let sys = 'BAS';
            if(localStorage.getItem('gradePreference')){
                sys = localStorage.getItem('gradePreference');
            }
            const answer = gradeToShow(climbsArr[i], sys);
            sys = answer.sys;
            const grade = answer.grade;
            const conv = answer.converted;
        
            const data = {
                id: climbsArr[i].id,
                flag: climbsArr[i].country.toLowerCase().replace(' ', ''),
                cliff: climbsArr[i].cliff,
                routeName: climbsArr[i].routeName,
                webPUrl: climbsArr[i].tileImage.url.replace(".jpg", ".webp"),
                url: '/climbs/' + returnClimbURL(climbsArr[i].routeName, climbsArr[i].cliff),
                status: status,
                icon: icon,
                saved: saved,
                unsaved: unsaved,
                done: done,
                sys: sys,
                grade: grade,
                conv: conv,
                dataGrade: climbsArr[i].dataGrade,
                length: climbsArr[i].length,
                pitches: climbsArr[i].pitches,
                approachTime: climbsArr[i].approachTime,
                approachDifficulty: climbsArr[i].approachDifficulty,
                abseil: boolToNumber(climbsArr[i].abseil),
                traverse: boolToNumber(climbsArr[i].traverse),
                loose: boolToNumber(climbsArr[i].loose),
                tidal: boolToNumber(climbsArr[i].tidal),
                seepage: boolToNumber(climbsArr[i].seepage),
                polished: boolToNumber(climbsArr[i].polished),
                draft: boolToNumber(climbsArr[i].draft),
                tileImageUrl: climbsArr[i].tileImage.url,
                tileImageAlt: climbsArr[i].tileImage.alt,
                geoLocation: climbsArr[i].geoLocation,
                county: climbsArr[i].county
            };
                    // Fill the template
            const cardHTML = fillCardTemplate(cardTemplateHTML, data);
            cardHolder.innerHTML += cardHTML;
        }
    }
    // The template keeps href/src/srcset as data-* so crawlers reading the raw
    // HTML don't extract literal {{placeholder}} URLs (they showed up as 404s
    // in Search Console). Promote them to real attributes now the cards exist.
    for (const attr of ['href', 'src', 'srcset']) {
        cardHolder.querySelectorAll('[data-' + attr + ']').forEach(function (el) {
            el.setAttribute(attr, el.getAttribute('data-' + attr));
            el.removeAttribute('data-' + attr);
        });
    }
    document.getElementById('loading').style.display = 'none';
    filterCards();
};

/**
CHANGES THE USERS STATUS OF THE CLIMB CARD BETWEEN NONE, WISHED & DONE
**/
window.cycleStatus = function(id){
    let statusFlag = document.getElementById(id + 'Status');
    let curentState = statusFlag.dataset.status;
    let wishlist = {};
    const cardName = (statusFlag.closest('.card')?.querySelector('h4')?.textContent || '').trim();
    const nameSuffix = cardName ? ' ' + cardName + '.' : '';
    switch(curentState) {
        case (""):
            statusFlag.dataset.status = "wished";
            statusFlag.innerHTML = "<i class='icon-heart' aria-hidden='true'></i>";
            statusFlag.setAttribute('aria-label', 'Saved to wishlist:' + nameSuffix + ' Press to mark as climbed.');
            break;
        case ("wished"):
            statusFlag.dataset.status = "done";
            statusFlag.innerHTML = "<i class='icon-ok' aria-hidden='true'></i>";
            statusFlag.setAttribute('aria-label', 'Marked as climbed:' + nameSuffix + ' Press to clear saved status.');
            break;
        default:
            statusFlag.dataset.status = "";
            statusFlag.innerHTML = "<i class='icon-heart-empty' aria-hidden='true'></i>";
            statusFlag.setAttribute('aria-label', 'Not saved:' + nameSuffix + ' Press to add to wishlist.');
            break;
    }
    let climbSti = document.getElementsByClassName('climb-status');
    for(let i = 0; i < climbSti.length; i++){
        wishlist[climbSti[i].dataset.climbid] = climbSti[i].dataset.status;
    }
    trackGA('wishlist', statusFlag.dataset.status, id + ' = ' + statusFlag.dataset.status);
    localStorage.setItem('wishlist', JSON.stringify(wishlist));
};

/**
 REMOVES ALL THE CARDS THEN SORTS THE ARRAY AND PUBLISHES IT
 **/
/**
 BUILDS THE DAY SCRUBBER FOR SORTING BY WEATHER ON A CHOSEN DAY
 A discrete slider over the days the feed can score, matching the grade
 slider vocabulary above it; weekend ticks stand out because that's when
 most trips happen.
 **/
function buildWeatherDayPicker(dayPicker) {
    const lastDay = FORECAST_DAY_OFFSETS;
    const formatDay = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric' });
    const dayName = offset => offset === 0 ? 'Today'
        : formatDay.format(new Date(Date.now() + offset * 86400000));
    let ticks = '';
    for (let offset = 0; offset <= lastDay; offset++) {
        const day = new Date(Date.now() + offset * 86400000);
        const weekend = (day.getDay() === 0 || day.getDay() === 6) ? ' wx-tick-weekend' : '';
        ticks += `<span class="wx-tick${weekend}" style="left:${(offset / lastDay * 100).toFixed(2)}%"></span>`;
    }
    dayPicker.innerHTML = `
        <div class="wx-track">
            <output id="weatherDayValue" class="wx-dayvalue" for="weatherDayRange">Today</output>
            <div class="wx-ticks">${ticks}</div>
            <input type="range" id="weatherDayRange" min="0" max="${lastDay}" step="1" value="0"
                   aria-label="Day to sort good weather by" aria-valuetext="Today" />
        </div>
        <div class="wx-dayends"><span>Today</span><span>${dayName(lastDay)}</span></div>`;
    const range = document.getElementById('weatherDayRange');
    const valueLabel = document.getElementById('weatherDayValue');
    const showValue = () => { // label follows the thumb; drag previews, release sorts
        const offset = parseInt(range.value);
        valueLabel.innerText = dayName(offset);
        range.setAttribute('aria-valuetext', dayName(offset));
        valueLabel.style.left = `calc(11px + (100% - 22px) * ${(offset / lastDay).toFixed(4)})`;
    };
    range.addEventListener('input', showValue);
    range.addEventListener('change', () => sortByWeatherDay(parseInt(range.value)));
    showValue();
}

window.sortCards = function(sortBy, direction) {
    if(sortBy !== 'distance' && sortBy !== 'weatherScore') { // avoid the geo-location call or weather being the default
        localStorage.setItem('sortOrder', sortBy + ',' + direction);
    }
    const dayPicker = document.getElementById('weatherDayPicker');
    if (dayPicker) { // day scrubber appears only while sorting by weather
        dayPicker.style.display = (sortBy === 'weatherScore') ? 'block' : 'none';
        const builtFor = new Date().toDateString(); // rebuild when a tab lives past midnight
        if (sortBy === 'weatherScore' && dayPicker.dataset.builtFor !== builtFor) {
            dayPicker.dataset.builtFor = builtFor;
            buildWeatherDayPicker(dayPicker);
        }
    }
    if (sortBy !== 'weatherScore' && window.weatherData) {
        // scores/icons may still be scoped to a day the user scrubbed to;
        // outside the weather sort, cards must show today's weather again
        generateWeatherScore(window.weatherData, dayKeyForOffset(window.weatherData, 0));
    }
    if (sortBy === 'weatherScore') {
        for (let i = 0; i < climbsData.climbs.length; i++) {
            if (climbsData.climbs[i].status === "publish") { // ensures unpublished climbs are not processed
                let climb = climbsData.climbs[i];
                let weatherScore = document.getElementById(climb.id).dataset.weatherScore;
                climbsData.climbs[i].weatherScore = weatherScore || '0'; // climbs without weather data sort last, not crash
            } else {
                climbsData.climbs[i].weatherScore = 0; 
            }
        }           
    }
    if (sortBy === 'distance' && userLat === null) {
        document.getElementById('loading').style.display = "block";
        document.getElementById('loadingMsg').innerHTML = "Requesting Geo-Location...";
        navigator.geolocation.getCurrentPosition(locationLoaded, locationFailed);
    }
    else {
        var c = document.getElementsByClassName("card");
        while (c.length > 0) c[0].remove();
        var climbsSorted = helper.arr.multisort(climbsData.climbs, [sortBy, 'dataGrade'], [direction, 'ASC']);
        publishCards(climbsSorted);
        filterCards(); // ensures filters are kept
    }
    if(localStorage.getItem('weather')){   // toDo check its up to date 
        const weatherData = JSON.parse(localStorage.getItem('weather'));
        document.querySelectorAll('.card').forEach(element => {
            let id = parseInt(element.id);
            const climbWeatherData = weatherData.find(data => data.climb=== id);
            if(!climbWeatherData){ return; } // no weather data for this climb - likley a new climb added since last weather fetch
            const iconWeather = document.getElementById(`weather-${id}`);
            const toggleWeather = document.getElementById(`toggle-weather-${id}`);
            const tempValues = document.getElementById(`temp-${id}`);
            iconWeather.className = 'weather ' + climbWeatherData.weather; // replace, don't add: the icon changes when sorting by another date
            iconWeather.title = climbWeatherData.weather.replace(/-/g, " ");
            tempValues.innerHTML = climbWeatherData.temp;
            document.getElementById(id).dataset.weatherScore = climbWeatherData.score;
            toggleWeather.classList.remove("toggle-weather-off");
        });
    }
};

/**
 FUNCTION TO ADD DISTANCE FROM USER TO CLIMB TO ALL CLIMBS THEN SORT ASC
 **/
window.locationLoaded = function(position) {
    userLat = position.coords.latitude;
    userLon = position.coords.longitude;
    for (let i = 0; i < climbsData.climbs.length; i++) {
        if (climbsData.climbs[i].status === "publish") { // ensures unpublished climbs are not processed
            let climb = climbsData.climbs[i];
            let distance = calcDistanceBetweenPoints(climb.geoLocation.split(',')[0], climb.geoLocation.split(',')[1], userLat, userLon);
            climbsData.climbs[i].distance = distance;
        } else {
            climbsData.climbs[i].distance = 100000; // ensures all climbs have a distance column
        }
    }
    document.getElementById('loading').style.display = "none";
    sortCards('distance', 'ASC');

};

window.locationFailed = function() {
    console.log("failed to get location");
};

/**
 FUNCTION TO GET KM BETWEEN TWO POINTS USING LAT LON
 **/
window.calcDistanceBetweenPoints = function(lat1, lon1, lat2, lon2) {
    var R = 6371; // km (change this constant to get miles)
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    var d = R * c;
    return d.toFixed(1); // km to 1 decimal place 
};

/**
 SHOW FULL CLIMB INFO - IE LOAD THE BACK OF THE CARD
 **/
window.showTile = function(climbId, popped = false) {
    // ToDo: clean this up - its a bit messy because the lastUpdate could be a timestamp or JS date string
    climbId = parseInt(climbId);
    let climb = localStorage.getItem('climb' + climbId) ? JSON.parse(localStorage.getItem('climb' + climbId)) : null;
    let localClimbFileDate = localStorage.getItem('climb' + climbId) ? Date.parse(climb.climbData.lastUpdate) : null; 
    localClimbFileDate = typeof localClimbFileDate == 'string' ? Date.parse(localClimbFileDate) : localClimbFileDate;
    let summaryFileClimbTime = climbsData.climbs.find(climb => climb.id === climbId).lastUpdate;
    summaryFileClimbTime = typeof summaryFileClimbTime == 'string' ? Date.parse(summaryFileClimbTime) : summaryFileClimbTime;

    if(climb !== null && localClimbFileDate >= summaryFileClimbTime){
        deliverChange(climb, popped);
    } else {
        fetch('/data/climbs/' + climbId + '.json', {
            cache: "no-cache",
            headers: {'Cache-Control': 'no-cache, no-store, max-age=0'}
        })
        .then(response => {
            if (response.ok) {
                return response.text();
            } 
        })
        .then(data => {
            if (data) {
                localStorage.setItem('climb' + climbId, data);
                climb = JSON.parse(data);
                deliverChange(climb, popped);
            }
        })
        .catch((e) => {
            console.log("couldn't load climbsData - likley connection error:" + e);
        });
    }
};

window.deliverChange = function(climb, popped){
    let climbData = climb.climbData;
    localStorage.setItem('focusId', climbData.id + 'Focus');
    localStorage.setItem('lastClimb', climbData.id );
     
    var url = '/climbs/' + returnClimbURL(climbData.routeName, climbData.cliff);
    if(popped === false) {
        window.history.pushState({"page": url}, climbData.cliff, url);
    }
    document.getElementById('overlay').setAttribute("style", "display:block;");
    document.getElementById('overlay').setAttribute("role", "dialog");
    document.getElementById('overlay').setAttribute("aria-modal", "true");
    document.getElementById('bdy').setAttribute("style", "overflow:hidden");
    document.addEventListener('keydown', overlayEscapeHandler);
    var fullCard = climbCard(climb);
    document.getElementById('overlay').innerHTML = fullCard;
    window.enhanceLightboxTriggers?.();
    var navHeight = document.getElementsByTagName("nav")[0].height;
    document.getElementById('climbCardDetails').style = `margin: ${navHeight}px 0 0 0;`;
    document.title = climbData.cliff + " - " + climbData.routeName;
    document.getElementById('articleTitle').focus(); // Set focus on the climb card article for accessibility 
    loadCurrentWeatherModule();
    if(climbData.tidal >= 1){
        loadTides(climbData.id);
    }
};

/**
 OPEN AN OVERLAY
 **/
window.openModal = async function(url, id) {
    localStorage.setItem('focusId', id);
    try {
        const response = await fetch(url, { cache: "no-cache" });
        if (!response.ok) {
            console.log('failed to get modal');
            return;
        }
        const resp = await response.text();
        const overlay = document.getElementById('overlay');
        overlay.innerHTML = resp;
        overlay.setAttribute("style", "display:block;background:rgba(0,0,0, 0.7);z-index:14;");
        overlay.setAttribute("role", "dialog");
        overlay.setAttribute("aria-modal", "true");
        document.getElementById('close')?.setAttribute("style", "display:block;"); // homepage has no #close element
        document.getElementById('bdy').setAttribute("style", "overflow:hidden");
        document.addEventListener('keydown', overlayEscapeHandler);
        document.getElementById('modalStart')?.focus(); // accessibility
        if(document.getElementById('useConverted')){
            initGradeConversionOverlay(); // the grade-conversion fragment needs its state restored
        }
    } catch (e) {
        console.log('There was a connection error of some sort', e);
    }
    const name = url.replace('/','');
    trackGA(name, 'Open', id);
};

/**
 CLOSE THE OVERLAY OR GO BACK TO HOMEPAGE
 **/
function initGradeConversionOverlay() {
    trackGA('gradeConversion', "open overlay", 'open');
    if (localStorage.getItem('gradePreference')) {
        document.querySelector(`input[type=radio][value=${localStorage.getItem('gradePreference')}]`).checked = true;
        try {
            document.getElementById(localStorage.getItem('gradePreference')).style.display = 'block';
        } catch (e) {
            console.log('no description for grade', localStorage.getItem('gradePreference'));
        }
    }
    if (localStorage.getItem('useConverted')) {
        document.getElementById('useConverted').checked = true;
    }
    updateTableHighlight();
}

function overlayEscapeHandler(event) {
    if (event.code !== 'Escape') {
        return;
    }
    const lightbox = document.getElementById('lightbox-overlay');
    if (lightbox && lightbox.style.display && lightbox.style.display !== 'none') {
        return; // the lightbox is on top and handles its own Escape
    }
    window.hideTile();
}

window.hideTile = function() {
    const overlay = document.getElementById('overlay');
    overlay.setAttribute("style", "display:none;background:rgba(0,0,0, 0.0);");
    overlay.removeAttribute("role");
    overlay.removeAttribute("aria-modal");
    document.removeEventListener('keydown', overlayEscapeHandler);
    document.getElementById('bdy').setAttribute("style", "");
    if(localStorage.getItem('focusId')){
        if(document.getElementById(localStorage.getItem('focusId'))){
            document.getElementById(localStorage.getItem('focusId')).focus();
            localStorage.removeItem('focusId');
        }
    }
};

function isScriptLoaded(url) {
    var scripts = document.getElementsByTagName('script');
    for (let i = 0; i < scripts.length; i++) {
        if (scripts[i].src.split("/").pop() == url.split("/").pop()) {
            return true;
        }
    }
    return false;
}

window.topoInteraction = function(climbId, name, cliff){
    toggleTopo();
    if(topoData === null || topoClimbId != climbId){
        // no data yet, or the data belongs to a card viewed earlier in the session
        tryLoadTopo(climbId);
    } else if(document.getElementById("staticTopo").style.display !== "none"){
        // local data but not loaded
        initTopo(climbId);
    } else {
        // loaded
        draw();
    }
    trackGA('topo', 'infoBox', 'ID = ' + climbId + ' | N = ' + name + ' on  ' + cliff, 0);
};
/**
 LOAD TOPO DATA JS OBJECT
 **/
window.tryLoadTopo = function (climbId, enviroment = '') {
    enviroment = (typeof enviroment === 'undefined') ? '' : enviroment; //makes this optional
    topoClimbId = climbId;
    topoData = (localStorage.getItem('climb' + climbId)) ? JSON.parse(localStorage.getItem('climb' + climbId)).topoData : null ;
    if (topoData === null) {
        // page was direct load so add data to local storage;
        const getData = async (climbId) => {
            const response = await fetch('/data/climbs/' + climbId + '.json', {cache: "no-cache"});
            let climbData = await response.json();
            localStorage.setItem('climb' + climbId, JSON.stringify(climbData));
            topoData = climbData.topoData;
            initTopo(climbId);
        }
        getData(climbId).catch((e) => {
            console.log(`Error loading Topo. ${e}`)
        });
    } else {
        initTopo(climbId);
    }
}

/**
 ALL THE TOPO DRAWING FUNCTIONS
 **/
// The drawing itself is in modules/topoDraw.js, shared with the topo editor
var scale, canvas, topoImages;
window.topoHelpers = topoHelpers; // lets tests wrap the draw helpers

window.initTopo = function() {
    canvas = document.getElementById("canvas");
    const data = topoData;
    topoImages = null;
    loadTopoImages(data).then((images) => {
        if (data !== topoData) return; // another climb was opened while this one loaded
        topoImages = images;
        draw();
    });
}

window.toggleTopo = function() {
    document.getElementById("staticTopo").style.display = "none";
    document.getElementById("canvas").style.display = "block";
}

// Opens the hero in the zoomable lightbox: the original photo, or the topo redrawn at the photo's full size
let heroBlobUrl = null;
window.openHeroZoom = function(event) {
    event?.preventDefault();
    const staticImg = document.querySelector('#staticTopo img');
    const alt = staticImg ? staticImg.alt : '';
    if (canvas && canvas.style.display === 'block' && topoImages) {
        const big = document.createElement('canvas');
        draw(big, true);
        big.toBlob((blob) => {
            if (heroBlobUrl) URL.revokeObjectURL(heroBlobUrl);
            heroBlobUrl = URL.createObjectURL(blob);
            openLightBox(heroBlobUrl, alt);
        }, 'image/jpeg', 0.9);
    } else if (staticImg) {
        openLightBox(staticImg.getAttribute('src'), alt);
    }
}

// A two-finger spread on the hero opens the zoom viewer
let pinchStart = null;
window.heroPinch = function(event) {
    if (event.touches.length !== 2) { pinchStart = null; return; }
    const [a, b] = event.touches;
    const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (event.type === 'touchstart' || pinchStart === null) {
        pinchStart = d;
    } else if (pinchStart > 0 && d > pinchStart * 1.15) {
        pinchStart = -1; // once per gesture
        openHeroZoom(event);
    }
}

window.updateScale = function(fullSize = false) {
    scale = fullSize ? 1 : fitScale(topoImages.img, document.getElementById("topoHolder").offsetWidth, window.innerHeight * 0.9);
}

// fullSize draws onto target at the photo's native resolution (for the zoom viewer)
window.draw = function(target = canvas, fullSize = false) {
    if (!topoImages) return; // initTopo draws once the photo loads
    updateScale(fullSize);
    drawTopo(target, topoData, topoImages, {
        scale,
        density: fullSize ? 1 : window.devicePixelRatio,
        layers: {
            infoBox: document.getElementById('c1').checked,
            route: document.getElementById('c2').checked,
            belays: document.getElementById('c3').checked,
            descent: document.getElementById('c4').checked,
            labels: document.getElementById('c5').checked,
            alternatives: document.getElementById('c6').checked,
        },
    });
}

/**
 ADDS SCRIPTS & CSS TO THE PAGE FOOTER
 **/
function loadNonEssential(type, url, mod = false){
    if(type == "script" && isScriptLoaded(url) === false){
        const tag =  document.createElement(type);
        tag.src = url
        tag.async = true;
        tag.defer = true;
        if(mod === true) { tag.type = "module";}
        document.getElementsByTagName("footer")[0].appendChild(tag);
    }
    if(type == "link"){
        const tag =  document.createElement(type);
        tag.rel = "stylesheet";
        tag.href = url;
        document.getElementsByTagName("footer")[0].appendChild(tag);
    }
}

// Automated browsers run the page's JS too; keep them out of GA. Copied in training/common/functions.js
function looksLikeBot(){
    return navigator.webdriver === true || /bot|crawl|spider|slurp|headless|lighthouse|phantom|puppeteer|playwright|selenium/i.test(navigator.userAgent);
}

/**
 LOADS THE ANALYTICS AFTER THE PAGE LOADS
 **/
function LoadAnalytics(){
    if(looksLikeBot()){ return; }
    window.performance.mark('gta-start');
    loadNonEssential("script", "https://www.googletagmanager.com/gtag/js?id=G-XR0EG1VTTE");
    setTimeout(function(){
        window.dataLayer = window.dataLayer || [];
        window.gtag = function() { dataLayer.push(arguments); }
        gtag('js', new Date());
        // GA4 directly - no longer relying on Google's UA connected-tag redirect
        gtag('config', 'G-XR0EG1VTTE');
        window.performance.mark('gta-end');
    }, 1000);

}

/**
 * LOAD TIDE INFO
 **/
window.loadTides = function (climbId) {
    if(climbId === undefined || climbId === null) {
        climbId = parseInt(document.getElementById('climbIdMeta').content);
    }
    if (document.getElementById('tideHolder')) {
        import("./modules/loadTide.js").then(module => {
            if (!window.tideData) {
                module.loadTides(climbId).then(tideData =>{
                    let localTide = module.fullTideDataForOneClimb(tideData, climbId);
                    let timeZone = JSON.parse(localStorage.getItem('climb' + climbId)).climbData.timeZone;
                    module.updateSpecificClimbTideInfo(localTide, timeZone);
                }).
                catch((e) => {
                    console.log("Can't load tide data. " + e);
                });
            } else {
                let localTide = module.fullTideDataForOneClimb(tideData, climbId);
                let timeZone = JSON.parse(localStorage.getItem('climb' + climbId)).climbData.timeZone;
                module.updateSpecificClimbTideInfo(localTide, timeZone);
            }
        })
    }
};

/**
 LOADS FULL WEATHER ON BACK OF CARD
 **/
window.loadCurrentWeatherModule = function(){
    const climbId = document.querySelector('meta[name="climbId"]')?.content;
    const cachedClimb = JSON.parse(localStorage.getItem('climb' + climbId) || 'null');
    if (!cachedClimb) {
        return; // first visit, nothing cached for this climb yet - skip weather hydration
    }
    const timeZone = cachedClimb.climbData.timeZone;
    if (window.weatherData) {
        if(weatherUpToDateCheck(window.weatherData)){
            let localWeather = fullWeatherForOneClimb(window.weatherData, climbId);
            if(localWeather){ // otherwise no weather data for this climb - likley a new climb added since last weather fetch
                updateSpecificClimbCurrentWeather(localWeather, timeZone);
            }
        }
    } else {
        loadWeather().then(response => {
            if(weatherUpToDateCheck(response)){
                let localWeather = fullWeatherForOneClimb(response, climbId);
                updateSpecificClimbCurrentWeather(localWeather, timeZone);
            }; 
        }).catch(error => {
            console.warn("Failed to load weather data:", error);   
        });
    }
}

// weatherBars() (per-day chevron navigation) was removed with the old rain bar
// chart; cached pages that still carry the chevrons must not throw on click
window.weatherBars = function() {};

/**
 SORT CLIMBS BY THE WEATHER ON A CHOSEN DAY (today .. +15 days)
 **/
window.sortByWeatherDay = function(offset) {
    if (!window.weatherData) { return; }
    // dayKeyForOffset anchors the offset on the crag's calendar (the feed can
    // be a day old) and clamps to the days the feed actually carries
    const dayKey = dayKeyForOffset(window.weatherData, offset);
    generateWeatherScore(window.weatherData, dayKey);
    sortCards('weatherScore', 'DESC'); // re-applies each card's icon/temp/score from the recomputed data, then filters
    trackGA('sort-and-filter', 'sort', 'weatherScore-day-' + dayKey, 0);
}

/**
 UPDATE TOTAL COUNTS
 **/
window.updateTotalCount = function(){
    let showing = 0;
    document.querySelectorAll('.card').forEach(card => {
        if(card.style.display != 'none'){
            showing += 1;
        }
    });
    document.getElementById('total').innerHTML = document.querySelectorAll('.card').length;
    document.getElementById('showing').innerHTML = showing;
};

/**
 * EXECUTE THE FILTER FUCTION BASED ON LOCAL STORAGE
 **/
function execFilter(){
    let filters = JSON.parse(localStorage.getItem('filters'));
    let advancedLabels = document.getElementsByClassName('advancedLabel');
    for(let i = 0; i < advancedLabels.length; i++){
        document.getElementById(advancedLabels[i].getAttribute('for')).checked = filters[advancedLabels[i].getAttribute('for')];
    }

    const keys = Object.keys(filters); // load range sliders from localstorage
    for(let i = 0; i < 2; i++){
        document.getElementById(keys[i] + 'Range1').value = filters[keys[i]].low;
        document.getElementById(keys[i] + 'Range2').value = filters[keys[i]].high;
        showVal([keys[i]]);
    }
    showVal('grade');
    updateTotalCount();
}

window.clearFilters = function(){    
    try {
        localStorage.removeItem('filters');
    } catch (e){
        // no filters
    }
    // reset the advanced filters
    let labels = document.getElementsByClassName('advancedLabel');
    for(let i = 0; i < labels.length; i++){
        document.getElementById(labels[i].getAttribute('for')).checked = true;
    }
    // reset the normal filters
    let filters = {
        "height" :   { "low" : 50, "high" : 720 },
        "grade" :    { "low" : 1,  "high" : 7   },
        "approach" : { "low" : 0,  "high" : 220 }
    };
    const keys = Object.keys(filters);
    for(let i = 0; i < keys.length; i++){
        document.getElementById(keys[i] + 'Range1').value = filters[keys[i]].low;
        document.getElementById(keys[i] + 'Range2').value = filters[keys[i]].high;  
        showVal([keys[i]]);
    }
    showVal('grade'); // ToDo: not sure why we need this here
    filterCards();
    return false;
}

/**
 STATE MACHINE
 **/
// need to handle history.onPopstate ie. user presses back OR forwards which makes it tricky!
window.onpopstate = function (event) {
    const lightboxOverlay = document.getElementById('lightbox-overlay');
    if (lightboxOverlay && lightboxOverlay.style.display !== 'none') {
        window.hideLightBox?.(); // back from the lightbox only closes it, the page beneath stays
        return;
    }
    if (event.state?.lightbox) {
        return; // forward onto the entry of a lightbox since closed
    }
    if(location.hash){
        return; // anchor link like #go-to-id
    }
    let pageToLoad = document.location.pathname;
    if(pageToLoad === '/' && document.getElementById('overlay').style.display === 'block'){ 
        // the climb Card overlay is being used
        hideTile();
        document.title = "The best multi-pitch rock climbs";
    } else if(pageToLoad.includes('/climbs/')){
        // only really happens if the user presses forwards
        if(localStorage.getItem('lastClimb')){
            showTile(localStorage.getItem('lastClimb'), true);
        } else {
            // forwards won't work
        }
    } else if(pageToLoad.includes('/blog/')){
        // else it's a content page
        getContent(pageToLoad, false);
    } else {
        history.back();
    }
};

/**
 NAV HIGHLIGHT FOR CURRENT PAGE
 **/
window.highlightNavLocation = function(){
    const navLinks = document.querySelectorAll('nav li a');
    navLinks.forEach(a => {
        if(a.getAttribute('href') === location.pathname){
            a.classList.add('current');
        }
    });
}

function init () {
    window.performance.mark('onload-event-happened');
    // Check it's the homepage
    var hp = document.getElementById('cardHolder') ? true : false;
    if (document.location.href.includes('/climbs/') === false && hp === true) {
        if(localStorage.getItem('sortOrder')){
            const options = document.querySelectorAll('#sortOrder option');
            options.forEach(option => {
                if(option.value === localStorage.getItem('sortOrder')){
                    option.setAttribute('selected', true);
                }
            });
            var sort = localStorage.getItem('sortOrder').split(',')[0];
            var direction = localStorage.getItem('sortOrder').split(',')[1];
            sort = sort === 'updateTimestamp' ? 'lastUpdate' : sort; // Important: for backwards compatibility with previous locally saved sortOrder
        } else {
            var sort = 'lastUpdate';
            var direction = 'DESC';
        }
        sortCards(sort, direction);
        if(localStorage.getItem('filters')){
            execFilter();
        }
        window.performance.mark('all-climbs-loaded');
    }
    if (geoLocationSupport === true && hp === true) {
        document.getElementById('distance').style.display = "block";
    }
    if(localStorage.getItem('showFilters') && hp === true){
        if(localStorage.getItem('showFilters') === 'true'){
            document.getElementById('advancedFilters').style.display = 'flex';
        }
    }
}
window.addEventListener('load', (event) => {
    // if the browser supports webP add a class to the body to allow css to use webp version
    webPsupport ? document.querySelector('body').classList.add('webp') : document.querySelector('body').classList.add('no-webp'); 
    
    var hp = document.getElementById('cardHolder') ? true : false;
    // Load HP only JS
    if (hp === true){
        if (window.weatherData) {
            if(weatherUpToDateCheck(window.weatherData)){
                // the loaded weather data is up to date; anchor on the visitor's
                // actual today (the feed itself can be up to a day old)
                const dayKey = dayKeyForOffset(window.weatherData, 0);
                updateWeatherOnHP(window.weatherData, dayKey);
                generateWeatherScore(window.weatherData, dayKey);
            }
        } else {
            loadWeather().then(response => {
                if(weatherUpToDateCheck(response)){
                    const dayKey = dayKeyForOffset(response, 0);
                    updateWeatherOnHP(response, dayKey);
                    generateWeatherScore(response, dayKey);
                };
            });
        }
        import("./modules/rangeSliders.js");
    }
    
    loadNonEssential("link", "/css/fontello.css");

    if(document.getElementById('tideHolder')){
        loadTides();
    }

    if (document.location.href.includes('/climbs/') === true) {
        loadCurrentWeatherModule()
    }
    if (document.location.href.includes('god-mode') === true && hp === false) {
        loadNonEssential("script", "/js/cms-mode.js", true); // To Do make import
        loadNonEssential("link", "/css/cms-styles.css")
    }
    if (document.location.href.includes('god-mode') === true && hp === true) {
        // lets user stay in "CMS mode" onHomepage
        document.getElementsByTagName("nav")[0].style.backgroundColor = '#5f1430';
        let anchors = document.querySelectorAll("a");
        anchors.forEach(aTag => {
            aTag.removeAttribute("onClick");
            aTag.href = aTag.href + "?god-mode";
        });
    }
    highlightNavLocation();
    LoadAnalytics();
});
