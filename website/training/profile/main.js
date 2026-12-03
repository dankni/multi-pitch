/* The Profile page: the account, the backup file, goals on or off and the UKC
   import - common/account.js's panel, kept open here. #accountLogin in the url
   goes straight to the sign up. */
document.addEventListener("DOMContentLoaded", () => {
    loadAccount().then(() => {
        drawAccountPanel();
        let target = location.hash ? document.getElementById(location.hash.slice(1)) : null;
        if(target !== null){ target.scrollIntoView(); }
    });
});
