/* The bar along the bottom of every training page: the app list, the Logs page,
   goals once switched on, the app last used, and the Profile page - on this page,
   where you are rather than a link. drawBottomNav() draws it again. Its CSS is the "Bottom navigation" block at the end of common/style.css. */
(function(){
    const lastAppKey = "trainingLastApp";

    function svg(viewBox, inner){
        return `<svg class="bottom-nav-icon" viewBox="${viewBox}" aria-hidden="true" focusable="false">${inner}</svg>`;
    }
    function glyph(name){
        return `<i class="demo-icon ${name} bottom-nav-icon" aria-hidden="true"></i>`;
    }

    // The same icons the app cards on the overview wear - trainingAppIcons in functions.js
    const apps = {
        "rings" : { "name" : "Rings", "icon" : appIcon("rings", "bottom-nav-icon") },
        "timer" : { "name" : "Circuit", "icon" : appIcon("timer", "bottom-nav-icon") },
        "gilford" : { "name" : "Gilford", "icon" : appIcon("gilford", "bottom-nav-icon") },
        "boulder" : { "name" : "Gym", "icon" : appIcon("boulder", "bottom-nav-icon") },
        "endurance" : { "name" : "Endurance", "icon" : appIcon("endurance", "bottom-nav-icon") },
        "loft" : { "name" : "Twister", "icon" : appIcon("loft", "bottom-nav-icon") },
        "dansloft" : { "name" : "Loft", "icon" : appIcon("dansloft", "bottom-nav-icon") },
        "nohangs" : { "name" : "No Hangs", "icon" : appIcon("nohangs", "bottom-nav-icon") },
        "tabata" : { "name" : "Tabata", "icon" : appIcon("tabata", "bottom-nav-icon") },
        "gaps" : { "name" : "Tindeq Arcade", "icon" : appIcon("gaps", "bottom-nav-icon") },
        "entorns" : { "name" : "Entorns", "icon" : appIcon("entorns", "bottom-nav-icon") },
        "maxpull" : { "name" : "Max Pull", "icon" : appIcon("maxpull", "bottom-nav-icon") },
        "trad" : { "name" : "Outside", "icon" : appIcon("trad", "bottom-nav-icon") },
        "tracker" : { "name" : "Tracker", "icon" : appIcon("tracker", "bottom-nav-icon") }
    };

    const menuIcon = glyph("icon-menu");
    const graphIcon = svg("0 0 100 100",
        `<g fill="currentColor"><rect x="10" y="54" width="20" height="36" rx="3"/><rect x="40" y="32" width="20" height="58" rx="3"/><rect x="70" y="12" width="20" height="78" rx="3"/></g>`);

    // /training/ is the overview, /training/progress/ the charts, /training/goals/
    // the goals, and /training/timer/ and the rest are the apps
    let match = /^\/training\/([a-z]+)\//.exec(location.pathname);
    let page = match ? match[1] : "overview";
    let here = apps[page] ? page : null;   // the app this is, if it is one
    window.trainingPageName = here ? apps[here].name : page;   // for analytics
    let last = here;
    try {
        if(here){ localStorage.setItem(lastAppKey, here); }
        else { last = localStorage.getItem(lastAppKey); }
    } catch(err){
        // storage blocked: no memory of the last app, which only costs the third button
    }
    if(!apps[last]){ last = null; }

    // A link somewhere else, or - for the page you are on - where you are
    function item(href, icon, label, current){
        let inner = `${icon}<span class="bottom-nav-label">${label}</span>`;
        return current
            ? `<span class="bottom-nav-item current" aria-current="page"><span class="bottom-nav-mark" aria-hidden="true"></span>${inner}</span>`
            : `<a class="bottom-nav-item" href="${href}">${inner}</a>`;
    }

    function appItem(){
        if(last === null){ return `<span class="bottom-nav-item empty" aria-hidden="true"></span>`; }
        return item(`/training/${last}/`, apps[last].icon, apps[last].name, here !== null);
    }

    function build(){
        let old = document.querySelector("nav.bottom-nav");
        // the goals page keeps its button when reached with goals off, until switched off from there
        let goals = goalsOn() || (old === null && page === "goals");
        let nav = document.createElement("nav");
        nav.className = "bottom-nav";
        nav.setAttribute("aria-label", "Training apps");
        nav.innerHTML = item("/training/", menuIcon, "Apps", page === "overview")
            + item("/training/progress/", graphIcon, "Logs", page === "progress")
            + (goals ? item("/training/goals/", svg("0 0 16 16", goalsIcon), "Goals", page === "goals").replace("bottom-nav-item", "bottom-nav-item goals-item") : "")
            + appItem()
            + item("/training/profile/", personIcon.replace("<svg ", '<svg class="bottom-nav-icon" '), "Profile", page === "profile").replace("bottom-nav-item", "bottom-nav-item profile-item");
        // the page you are on: back to it, from a panel over it
        nav.addEventListener("click", event => {
            if(event.target.closest(".current")){ Object.keys(navPanels).forEach(closeOverlay); }
        });
        if(old !== null){
            // Goals slides in or out as it is switched
            let had = old.querySelector(".goals-item:not(.leaving)");
            let still = matchMedia("(prefers-reduced-motion: reduce)").matches;
            if(had !== null && !goals && !still){
                had.classList.add("leaving");
                had.addEventListener("animationend", () => old.replaceWith(nav), { once: true });
                return;
            }
            old.replaceWith(nav);
            showSignedIn();
            if(had === null && goals && !still){ nav.querySelector(".goals-item").classList.add("entering"); }
            return;
        }
        document.body.appendChild(nav);
        document.documentElement.classList.add("has-bottom-nav");
        showSignedIn();
        // the info panel's first card wears the page's icon: the app's, the progress graph, or the i
        let pageIcon = document.querySelector("#about [data-page-icon]");
        if(pageIcon !== null){ pageIcon.innerHTML = here ? apps[here].icon : page === "progress" ? graphIcon : glyph("icon-info"); }
    }

    window.drawBottomNav = build;

    if(document.readyState === "loading"){
        document.addEventListener("DOMContentLoaded", build);
    } else {
        build();
    }
})();
