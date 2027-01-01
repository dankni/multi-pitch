// The three training apps that share the two tap confirm in
// website/training/common/functions.js, plus the lap timer's own clock handling.
//
// Every test freezes the clock with cy.clock() before the page loads, so elapsed
// time is driven by cy.tick() rather than by how long the test takes to run.
describe('Training apps', function () {
    const appUrl = Cypress.env('appUrl');
    const sessionDate = new Date(2026, 8, 13, 12, 0, 0); // midday, so the UTC date the apps log matches

    // Analytics is loaded by common/functions.js on every one of these pages.
    // Stubbing it keeps the run off the network and out of the frozen clock's way.
    function stubAnalytics() {
        cy.intercept({ hostname: 'www.googletagmanager.com' }, { statusCode: 204, body: '' });
    }

    // The apps register a service worker, which would serve these specs a cached
    // copy of the last run's files. A no-op register keeps every visit on the
    // real files without the apps having to know they are being tested.
    // It is an event target, as the real one is, with a version already in
    // charge - so a test can say a new one has taken over with controllerchange.
    Cypress.on('window:before:load', (win) => {
        let serviceWorker = new win.EventTarget();
        Object.assign(serviceWorker, {
            register: () => Promise.resolve(),
            getRegistrations: () => Promise.resolve([]),
            controller: {}
        });
        Object.defineProperty(win.navigator, 'serviceWorker', { value: serviceWorker, configurable: true });
    });

    // Many taps as one command, with the page's own click: much quicker than a
    // cy.click() a tap. Each is looked up as it comes, as a tap can redraw the
    // list it was in.
    function tap(...selectors) {
        cy.document().then((doc) => selectors.forEach((selector) => doc.querySelector(selector).click()));
    }
    const times = (count, selector) => Array(count).fill(selector);

    // A stand-in Bangle.js: each line written to it is run. An expression
    // asked for is answered by `answer` and kept in `asked`, anything else
    // in `ran`; opening Climb Log says up, and hi says what `hi` gives.
    function fakeBangle(win, answer = () => 1, hi = () => [{ t: 'hello' }]) {
        win.ran = [];
        win.asked = [];
        let tx = new win.EventTarget();
        tx.startNotifications = () => Promise.resolve();
        win.watchSays = (message) => {
            tx.value = new win.DataView(new win.TextEncoder().encode('>' + JSON.stringify(message) + '\r\n').buffer);
            tx.dispatchEvent(new win.Event('characteristicvaluechanged'));
        };
        const later = (messages) => Promise.resolve().then(() => messages.forEach(win.watchSays));
        let typed = '';
        let rx = { writeValue: (bytes) => {
            typed += new win.TextDecoder().decode(bytes);
            let lines = typed.split('\n');
            typed = lines.pop();
            lines.forEach((line) => {
                line = line.replace(/^[\x03\x10]+/, '');
                let asking = line.match(/^Bluetooth\.println\(JSON\.stringify\(\{t:"r",i:(\d+),v:\((.*)\)\}\)\)$/);
                if (asking) {
                    win.asked.push(asking[2]);
                    later([{ t: 'r', i: Number(asking[1]), v: answer(asking[2]) }]);
                    return;
                }
                win.ran.push(line);
                if (line === 'load("mplog.app.js")') { later([{ t: 'up' }]); }
                if (line.startsWith('mplog({"t":"hi"')) { later(hi()); }
            });
            return Promise.resolve();
        } };
        let service = { getCharacteristic: (uuid) => Promise.resolve(uuid.startsWith('6e400003') ? tx : rx) };
        let device = new win.EventTarget();
        device.name = 'Bangle.js 1a2b';
        device.gatt = {
            connected: false,
            connect: () => { device.gatt.connected = true; return Promise.resolve({ getPrimaryService: () => Promise.resolve(service) }); },
            disconnect: () => { device.gatt.connected = false; device.dispatchEvent(new win.Event('gattserverdisconnected')); }
        };
        win.bangleDevice = device;
        Object.defineProperty(win.navigator, 'bluetooth', { configurable: true,
            value: { requestDevice: () => Promise.resolve(device) } });
    }

    // The Profile page, from the bottom nav: the account, the backup and the UKC import
    function openProfile(){
        cy.get('.bottom-nav .profile-item').click();
        cy.location('pathname').should('eq', '/training/profile/');
        waitForAccount();
    }

    // drawn once the account's scripts have loaded, which a slow CI machine can take a while over
    function waitForAccount(){
        cy.get('#account', { timeout: 15000 }).should('be.visible');
    }

    // FINISH, and on past the start and finish where the summary shows them first
    function finish(){
        cy.get('#finishButton').click();
        cy.get('body').then(($body) => {
            let next = $body.find('#finishSummary[data-step] #summaryNext');
            if(next.length){ cy.wrap(next).click(); }
        });
    }

    // A session in an app's log opened, if it folds, and what is inside it
    function openLog(index = 0){
        cy.get('#log .log-entry').eq(index).then(($entry) => {
            if($entry.is('details') && !$entry.prop('open')){ cy.wrap($entry).find('summary').click(); }
        });
        return cy.get('#log .log-entry').eq(index);
    }
    const logEdit = (index) => openLog(index).find('[data-log="edit"]');
    const logDelete = (index) => openLog(index).find('[data-log="delete"]');
    const logNote = (index) => openLog(index).find('.log-note');

    // A stand-in Progressor: its data point fires what a test sends, and the
    // control point keeps every command written to it
    function fakeProgressor(win) {
        win.written = [];
        let data = new win.EventTarget();
        data.startNotifications = () => Promise.resolve();
        let control = { writeValue: (bytes) => { win.written.push(bytes[0]); return Promise.resolve(); } };
        let service = { getCharacteristic: (uuid) => Promise.resolve(uuid.startsWith('7e4e1702') ? data : control) };
        let device = new win.EventTarget();
        device.name = 'Progressor_1234';
        device.gatt = {
            connected: false,
            connect: () => { device.gatt.connected = true; return Promise.resolve({ getPrimaryService: () => Promise.resolve(service) }); },
            disconnect: () => { device.gatt.connected = false; device.dispatchEvent(new win.Event('gattserverdisconnected')); }
        };
        win.progressorDevice = device;
        // a reply to a command: code 0, four bytes, a uint32 of millivolts for the battery
        win.sendBattery = (mv) => {
            let packet = new DataView(new ArrayBuffer(6));
            packet.setUint8(0, 0);
            packet.setUint8(1, 4);
            packet.setUint32(2, mv, true);
            data.value = packet;
            data.dispatchEvent(new win.Event('characteristicvaluechanged'));
        };
        // a weight notification: code 1, eight bytes, then kg and microseconds
        win.sendKg = (kg) => {
            let packet = new DataView(new ArrayBuffer(10));
            packet.setUint8(0, 1);
            packet.setUint8(1, 8);
            packet.setFloat32(2, kg, true);
            packet.setUint32(6, 123456, true);
            data.value = packet;
            data.dispatchEvent(new win.Event('characteristicvaluechanged'));
        };
        Object.defineProperty(win.navigator, 'bluetooth', { configurable: true,
            value: { requestDevice: () => Promise.resolve(device) } });
    }

    // A stand-in heart rate monitor beside the Bangle: the browser's picker gives
    // it when asked for the heart rate service, and hrmSays sends a reading
    function fakeHrm(win) {
        let measurement = new win.EventTarget();
        measurement.startNotifications = () => Promise.resolve();
        win.hrmSays = (bpm, wide) => {
            measurement.value = new win.DataView(new win.Uint8Array(wide ? [1, bpm & 255, bpm >> 8] : [0, bpm]).buffer);
            measurement.dispatchEvent(new win.Event('characteristicvaluechanged'));
        };
        let device = new win.EventTarget();
        device.name = 'Fitbit Air';
        device.gatt = {
            connected: false,
            connect: () => {
                device.gatt.connected = true;
                return Promise.resolve({ getPrimaryService: () => Promise.resolve({ getCharacteristic: () => Promise.resolve(measurement) }) });
            },
            disconnect: () => { device.gatt.connected = false; device.dispatchEvent(new win.Event('gattserverdisconnected')); }
        };
        win.hrmDevice = device;
        let bangle = win.navigator.bluetooth.requestDevice;
        Object.defineProperty(win.navigator, 'bluetooth', { configurable: true,
            value: { requestDevice: (options) => options.filters.some((filter) => filter.services) ? Promise.resolve(device) : bangle(options) } });
    }

    // A stand-in Bluetooth clicker, beside a stand-in Bangle if there is one:
    // what is written to it is kept in `toClicker`, a line of JSON each, and hi
    // says what `hi` gives
    function fakeClicker(win, hi = () => [{ t: 'hello' }], name = 'climb-tracker-dans') {
        win.toClicker = [];
        let tx = new win.EventTarget();
        tx.startNotifications = () => Promise.resolve();
        win.clickerSays = (message) => {
            tx.value = new win.DataView(new win.TextEncoder().encode(JSON.stringify(message) + '\n').buffer);
            tx.dispatchEvent(new win.Event('characteristicvaluechanged'));
        };
        let typed = '';
        let rx = { writeValue: (bytes) => {
            typed += new win.TextDecoder().decode(bytes);
            let lines = typed.split('\n');
            typed = lines.pop();
            lines.forEach((line) => {
                let message = JSON.parse(line);
                win.toClicker.push(message);
                if (message.t === 'hi') { Promise.resolve().then(() => hi().forEach(win.clickerSays)); }
            });
            return Promise.resolve();
        } };
        let service = { getCharacteristic: (uuid) => Promise.resolve(uuid.startsWith('6e400003') ? tx : rx) };
        let device = new win.EventTarget();
        device.name = name;
        device.gatt = {
            connected: false,
            connect: () => { device.gatt.connected = true; return Promise.resolve({ getPrimaryService: () => Promise.resolve(service) }); },
            disconnect: () => { device.gatt.connected = false; device.dispatchEvent(new win.Event('gattserverdisconnected')); }
        };
        win.clickerDevice = device;
        let others = win.navigator.bluetooth && win.navigator.bluetooth.requestDevice;
        Object.defineProperty(win.navigator, 'bluetooth', { configurable: true,
            value: { requestDevice: (options) => options.filters.some((filter) => name.startsWith(filter.namePrefix)) ? Promise.resolve(device) : others(options) } });
    }

    function connectClicker() {
        cy.get('#clickerSwitch').check({ force: true });
        cy.get('#clickerStatusText').should('have.text', 'Clicker connected');
    }

    // what the phone last sent Climb Log to show
    function lastState(win) {
        let sent = win.ran.filter((line) => line.startsWith('if(global.mplog)mplog('));
        return JSON.parse(sent[sent.length - 1].slice('if(global.mplog)mplog('.length, -1));
    }

    // switched on under the cog, which connects it
    function connectWatch() {
        cy.get('#useWatch').check({ force: true });
        cy.get('#watchStatusText').should('have.text', 'Watch connected');
    }

    beforeEach(() => {
        cy.clearLocalStorage();
        stubAnalytics();
        // a page reloading itself can miss the stub above, and a real worker would serve the tests after it
        cy.intercept('/training/sw.js', { statusCode: 404 });
        cy.clock(sessionDate.getTime());
    });

    describe('Lap timer', function () {
        const timerUrl = appUrl + '/training/timer/';

        it('shows the clock and laps on the watch, and laps from it', () => {
            cy.visit(timerUrl, { onBeforeLoad: (win) => { win.localStorage.setItem('lapTimerGrade', 'V4'); fakeBangle(win); } });
            connectWatch();   // before a session, as the bar is always there
            cy.get('#watchHelp').should('not.exist');
            cy.window().should((win) => expect(lastState(win)).to.deep.equal({ t: 'state', m: 'lap', s: 'idle', e: 0, n: 0, g: '' }));
            cy.get('#primaryButton').click();
            cy.tick(5000);
            cy.window().then((win) => win.watchSays({ t: 'lap' }));
            cy.get('#lapCount').should('have.text', '1');
            cy.window().should((win) => expect(lastState(win)).to.deep.equal({ t: 'state', m: 'lap', s: 'running', e: 5000, n: 1, g: 'V4', id: win.eval('session.id'), ev: 0, h: 1 }));
            cy.get('#primaryButton').click();
            cy.window().then((win) => win.watchSays({ t: 'lap' }));   // paused: no lap
            cy.get('#lapCount').should('have.text', '1');
            cy.window().should((win) => expect(lastState(win)).to.include({ s: 'paused', n: 1 }));
        });

        // Start the clock and put `laps` laps on it, one every ten seconds
        function runSession(laps) {
            cy.get('#primaryButton').click();
            for (let i = 0; i < laps; i++) {
                cy.tick(10000);
                cy.get('#lapButton').click();
            }
        }

        // 3 laps over 30 days ago, 1 this month
        it('saves at FINISH, saves the stars and note as they change, and takes it out again on DELETE SAVE', () => {
            cy.visit(timerUrl);
            runSession(2);
            finish();
            const saved = (win) => JSON.parse(win.localStorage.getItem('lapTimerLog') || '[]');
            cy.window().then((win) => expect(saved(win).map((entry) => entry.laps)).to.deep.equal([2]));
            cy.get('#saveSession').should('have.text', 'DONE');
            cy.get('#rate4').click();
            cy.get('#sessionComment').type('Pumped');
            cy.window().then((win) => {
                expect(saved(win)[0].rating).to.equal(4);
                expect(saved(win)[0].comment).to.equal('Pumped');
            });
            cy.get('[data-action="backToSession"]').click();
            cy.get('#saveSession').should('have.text', 'SAVE SESSION');
            // back from it, RESET and DELETE SAVE in place of the timer's RESET
            cy.get('#reset').should('not.be.visible');
            cy.get('#resetStored').should('be.visible').and('have.text', 'RESET');
            cy.get('#deleteSave').should('be.visible').and('have.text', 'DELETE SAVE');
            cy.get('#deleteSave').click();
            cy.tick(100);
            cy.get('.toast.danger').should('be.visible').and('contain', 'Delete the session from');
            cy.get('.toast.danger .toast-confirm').should('have.text', 'DELETE').click();
            cy.window().then((win) => expect(saved(win)).to.have.length(0));
            cy.get('#deleteSave').should('not.be.visible');
            cy.get('#log').should('not.contain', '2 laps');
        });

        it('keeps the session in the log on RESET back from the summary', () => {
            cy.visit(timerUrl);
            runSession(2);
            finish();
            cy.get('[data-action="backToSession"]').click();
            cy.get('#resetStored').click();
            cy.get('.toast.danger').should('not.exist');
            cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('lapTimerLog')).map((entry) => entry.laps)).to.deep.equal([2]));
            cy.get('#resetStored').should('not.be.visible');
            cy.get('#reset').should('not.be.visible');
        });

        it('counts time once started', () => {
            cy.visit(timerUrl);
            cy.get('#primaryButton').click();
            cy.get('#primaryButton').should('contain', 'PAUSE');
            cy.get('#lapButton').should('not.be.disabled');
            cy.tick(65000);
            cy.get('#elapsed').should('have.text', '01:05');
        });

        it('counts a lap on every tap and nothing else', () => {
            cy.visit(timerUrl);
            runSession(3);
            cy.get('#lapCount').should('have.text', '3');
            cy.get('#elapsed').should('have.text', '00:30');
        });

        it('ignores the lap button while paused', () => {
            cy.visit(timerUrl);
            runSession(1);
            cy.get('#primaryButton').click(); // PAUSE
            cy.get('#lapButton').should('be.disabled');
            cy.get('#lapButton').click({ force: true });
            cy.get('#lapCount').should('have.text', '1');
        });

        it('leaves paused time off the clock', () => {
            cy.visit(timerUrl);
            cy.get('#primaryButton').click();
            cy.tick(5000);
            cy.get('#primaryButton').click(); // PAUSE
            cy.tick(600000);                  // ten minutes stood around
            cy.get('#elapsed').should('have.text', '00:05');
            cy.get('#primaryButton').should('contain', 'RESUME').click();
            cy.tick(5000);
            cy.get('#elapsed').should('have.text', '00:10');
        });

        it('picks the session back up after a reload', () => {
            cy.visit(timerUrl);
            runSession(2);
            cy.reload();
            // a reload re-installs the frozen clock back at sessionDate; put it where
            // the wall clock would really be (20s in), then let the ticker redraw
            cy.clock().then((clock) => clock.setSystemTime(sessionDate.getTime() + 20000));
            cy.tick(1000);
            cy.get('#lapCount').should('have.text', '2');
            cy.get('#elapsed').should('have.text', '00:21'); // and it kept counting
            cy.get('#primaryButton').should('contain', 'PAUSE'); // still running
        });

        it('keeps the session on the first reset tap and clears it on the second', () => {
            cy.visit(timerUrl);
            runSession(2);
            cy.get('#primaryButton').click(); // PAUSE
            cy.get('#reset').click();
            cy.get('#reset').should('contain', 'SURE?');
            cy.get('#lapCount').should('have.text', '2');
            cy.get('#elapsed').should('have.text', '00:20');
            cy.get('#reset').click();
            cy.get('#lapCount').should('have.text', '0');
            cy.get('#elapsed').should('have.text', '00:00');
            cy.get('#primaryButton').should('contain', 'START');
        });

        it('saves a finished session to the log', () => {
            cy.visit(timerUrl);
            runSession(4);
            // when it was started and finished first, to put right
            cy.get('#finishButton').click();
            cy.get('#sessionStart').should('be.visible').and('have.value', '12:00');
            cy.get('#summaryNext').click();
            cy.get('#rate4').click();
            cy.get('#saveSession').click();
            cy.get('#about').should('be.visible');
            cy.window().then((win) => {
                let saved = JSON.parse(win.localStorage.getItem('lapTimerLog'))[0];
                expect(saved.start).to.be.a('number');
                expect(saved.finish).to.be.at.least(saved.start);
            });
            // stored as yyyy-mm-dd, listed as "13 Sep" with "2026" on the line below
            cy.get('#log').should('contain', '13 Sep').and('contain', '2026')
                .and('contain', '4 laps').and('contain', '0:00:40');
            cy.get('#stats').should('contain', '1 session').and('contain', '4 laps');
            cy.get('#log .rating-face.rating-4').should('have.length', 1);
            // the app is back to a clean slate ready for the next session
            cy.get('#elapsed').should('have.text', '00:00');
            cy.get('#lapCount').should('have.text', '0');
            cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('lapTimerLog'))[0]).not.to.have.property('grade'));
        });

        it('logs each lap as a boulder of the grade set under the cog', () => {
            cy.visit(timerUrl);
            cy.get('label[for="grade-none"]').should('exist');
            // V0 to V10: a circuit is laps of something well within you
            cy.get('#grade-V10').should('exist');
            cy.get('#grade-V11').should('not.exist');
            cy.get('nav .icon-cog').click();
            cy.get('label[for="grade-V3"]').click();
            cy.get('body').type('{esc}');
            cy.get('#lapLabel').should('have.text', 'V3 laps');
            runSession(9);
            finish();
            cy.get('#saveSession').click();
            cy.get('#log').should('contain', '9 laps of V3');
            cy.window().then((win) => {
                let entry = JSON.parse(win.localStorage.getItem('lapTimerLog'))[0];
                expect(entry.grade).to.equal('V3');
                expect(entry.laps).to.equal(9);
            });
            // the setting sticks for the next session
            cy.reload();
            cy.get('#grade-V3').should('be.checked');
            // and the progress page counts them as boulders
            cy.visit(appUrl + '/training/progress/');
            cy.get('#boulderTotal').should('have.text', '9 boulders, 0 before');
            cy.get('#allLogs').should('contain', '9 laps of V3');
        });

        it('adds a missing session through the usual save panel', () => {
            cy.visit(timerUrl);
            cy.get('.icon-info').click();
            cy.get('#addMissingLink').click();
            cy.get('#about').should('not.be.visible');
            cy.get('#missingDate').should('have.value', '2026-09-13').clear().type('2026-09-10');
            cy.get('#missingMinutes').clear().type('65');
            cy.get('#missingLaps').clear().type('12');
            cy.get('#elapsed').should('have.text', '65:00');
            cy.get('#lapCount').should('have.text', '12');
            cy.get('#rate3').click();
            cy.get('#sessionComment').type('forgot to press start');
            cy.get('#saveSession').click();
            cy.get('#log').should('contain', '10 Sep').and('contain', '12 laps').and('contain', '1:05:00');
            cy.get('#log .rating-face.rating-3').should('have.length', 1);
            cy.get('#missingDiv').should('not.be.visible');
            cy.get('#elapsed').should('have.text', '00:00');
        });

        it('only offers a missing session while nothing else is under way', () => {
            cy.visit(timerUrl);
            runSession(1);
            cy.get('.icon-info').click();
            cy.get('#addMissingLink').should('not.be.visible');
        });

        it('deletes a logged session once the delete is confirmed in a toast', () => {
            cy.visit(timerUrl);
            runSession(1);
            finish();
            cy.get('#saveSession').click();
            logDelete().click();
            cy.tick(100);
            cy.get('.toast.danger').should('be.visible').and('contain', 'Delete the session from');
            cy.get('.toast.danger .toast-confirm').should('have.text', 'DELETE').click();
            cy.get('#log').should('contain', 'No sessions saved yet');
        });

        it('keeps a session when its delete is cancelled or the toast closed', () => {
            cy.visit(timerUrl);
            runSession(1);
            finish();
            cy.get('#saveSession').click();
            logDelete().click();
            cy.tick(100);
            cy.get('.toast.danger .toast-reject').click();
            cy.tick(400);
            cy.get('.toast.danger').should('not.exist');
            cy.get('#log [data-log="delete"]').should('have.length', 1);
            logDelete().click();
            cy.tick(100);
            cy.get('.toast.danger .toast-close').click();
            cy.tick(400);
            cy.get('.toast.danger').should('not.exist');
            cy.get('#log [data-log="delete"]').should('have.length', 1);
            cy.tick(10000);   // and it never goes ahead on its own
            cy.get('#log [data-log="delete"]').should('have.length', 1);
        });
    });

    describe('Gilford tick list', function () {
        const gilfordUrl = appUrl + '/training/gilford/';

        it('shows the three routes of a panel on the watch, and ticks them from it', () => {
            cy.visit(gilfordUrl, { onBeforeLoad: fakeBangle });
            cy.get('#primaryButton').click();
            connectWatch();
            cy.window().should((win) => {
                let state = lastState(win);
                expect(state).to.include({ m: 'panel', s: 'running', n: 0, of: 24 });
                expect(state.P).to.have.length(8);
                expect(state.P[2]).to.deep.equal([[7, '4+', 0, '#ffd400', '#000'], [8, '6a+', 0, '#ff851b', '#000'], [9, '6c', 0, '#2ecc40', '#000']]);
            });
            cy.window().then((win) => { win.watchSays({ t: 'tick', r: 7, on: 1 }); win.watchSays({ t: 'tick', r: 12, on: 1 }); });
            cy.get('#tickCount').should('have.text', '2');
            cy.get('#route7').should('have.attr', 'aria-pressed', 'true');
            cy.window().then((win) => { win.watchSays({ t: 'tick', r: 12, on: 1 }); win.watchSays({ t: 'tick', r: 7, on: 0 }); });   // already ticked, then taken back
            cy.get('#tickCount').should('have.text', '1');
            // in the recent logs, as the gym does
            cy.contains('summary', 'Show recent logs').click();
            cy.get('#recentLogs li').should('have.length', 3);
            cy.get('#recentLogs li').eq(0).should('contain', 'Yellow 4+ taken back');
            cy.get('#recentLogs li').eq(1).should('contain', 'Blue 7a ticked');
            cy.window().should((win) => expect(lastState(win).P[3][2]).to.deep.equal([12, '7a', 1, '#0074d9', '#fff']));
            cy.window().then((win) => win.watchSays({ t: 'finish' }));
            cy.get('body').should('have.attr', 'data-state', 'saving');
        });

        it('ticks climbs and counts them', () => {
            cy.visit(gilfordUrl);
            cy.get('#primaryButton').click();
            cy.get('#route7').click();
            cy.get('#route12').click();
            cy.get('#tickCount').should('have.text', '2');
            cy.get('#route7').should('have.attr', 'aria-pressed', 'true');
            cy.get('#summary').should('contain', '7a'); // route 12 is the hardest ticked
        });

        it('discards a session with nothing ticked on the first tap', () => {
            cy.visit(gilfordUrl);
            cy.get('#primaryButton').click();
            cy.get('#discard').click();
            cy.get('#sessionHolder').should('not.be.visible');
            cy.get('#primaryButton').should('be.visible');
        });

        it('keeps the ticks on the first discard tap and drops them on the second', () => {
            cy.visit(gilfordUrl);
            cy.get('#primaryButton').click();
            cy.get('#route7').click();
            cy.get('#route12').click();
            cy.get('#discard').click();
            cy.get('#discard').should('contain', 'SURE?');
            cy.get('#tickCount').should('have.text', '2');
            cy.get('#sessionHolder').should('be.visible');
            cy.get('#discard').click();
            cy.get('#sessionHolder').should('not.be.visible');
        });

        it('saves a session and reopens it for editing', () => {
            cy.visit(gilfordUrl);
            cy.get('#primaryButton').click();
            cy.get('#route7').click();
            finish();
            cy.get('#rate3').click();
            cy.get('#saveSession').click();
            cy.get('#log').should('contain', '1 climb');
            logEdit().click();
            cy.get('#route7').should('have.attr', 'aria-pressed', 'true');
            cy.get('#saveSession').should('have.text', 'UPDATE SESSION');
            // the reopened session must not arrive with a stale SURE? on the button
            cy.get('#discard').should('have.text', 'CANCEL EDIT');
        });
    });

    describe('Loft climb tracker', function () {
        const loftUrl = appUrl + '/training/loft/';

        // The app builds a SpeechRecognition on load. Stubbing it keeps the test
        // off the microphone and off the network, whichever browser this runs in.
        function visitLoft() {
            cy.visit(loftUrl, {
                onBeforeLoad(win) {
                    win.webkitSpeechRecognition = function () {
                        this.start = () => {};
                        this.abort = () => {};
                    };
                    win.SpeechRecognition = win.webkitSpeechRecognition;
                }
            });
        }

        // START runs a spoken "three, two, one" before the clock begins. Each word
        // waits on the voice, falling back to a one second timeout if the speech
        // engine never reports a start, so the count-in is ticked out generously
        // rather than assuming which of those two paths this browser takes.
        function startAndCountIn() {
            cy.get('#primaryButton').click();
            cy.tick(8000); // the countdown, however slowly it gets through
            cy.tick(2000); // and some time on the clock
        }

        it('saves on FINISH, the stars saved over it, and SAVE adds no second one', () => {
            visitLoft();
            startAndCountIn();
            finish();
            const savedLog = () => cy.window().its('localStorage').invoke('getItem', 'loftLog').then((log) => JSON.parse(log));
            savedLog().should('have.length', 1);
            cy.get('#rate3').click();
            savedLog().should((log) => {
                expect(log).to.have.length(1);
                expect(log[0].rating).to.equal(3);
            });
            cy.get('#saveSession').click();
            savedLog().should('have.length', 1);
        });

        it('says in a warning toast, up until closed, when a session cannot be saved', () => {
            visitLoft();
            startAndCountIn();
            cy.window().then((win) => {
                cy.stub(win.Storage.prototype, 'setItem').callsFake(function (key) {
                    if (key === 'loftLog') { throw new win.DOMException('full', 'QuotaExceededError'); }
                });
            });
            finish();
            cy.tick(100);
            cy.get('.toast.warn').should('be.visible').and('contain', 'Session not saved');
            cy.tick(10000);
            cy.get('.toast.warn').should('be.visible');
        });

        // the two tap reset is common/functions.js's, tested in full on the lap timer
        it('offers reset only while paused, disarms it after a few seconds, and clears the session on a second tap', () => {
            visitLoft();
            startAndCountIn();
            cy.get('#reset').should('not.be.visible');
            cy.get('#elapsed').should('not.have.text', '00:00');
            cy.get('#primaryButton').click(); // PAUSE
            cy.get('#reset').should('be.visible').click();
            cy.get('#reset').should('contain', 'SURE?');
            cy.tick(4000);
            cy.get('#reset').should('contain', 'RESET');
            cy.get('#elapsed').should('not.have.text', '00:00'); // nothing lost
            cy.get('#reset').click();
            cy.get('#reset').click();
            cy.get('#elapsed').should('have.text', '00:00');
            cy.get('#moves').should('have.text', '0');
            cy.get('#primaryButton').should('contain', 'START');
        });
    });

    // Rock rings and no hangs share common/workout.js. A voice that starts at once
    // makes the count in exactly three seconds, and keeps what was said.
    describe('Workouts run to a clock', function () {
        function visitWorkout(path, before) {
            cy.visit(appUrl + path, {
                onBeforeLoad(win) {
                    win.spoken = [];
                    // tones by frequency: the ping is the high one, the beeps the low.
                    // The hum that keeps the stream open starts and stops with no time.
                    win.tones = [];
                    win.humming = false;
                    win.AudioContext = function () {
                        let node = () => ({ connect: (next) => next, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } });
                        return {
                            state: 'running', currentTime: 0, destination: {},
                            createGain: node,
                            createDynamicsCompressor: () => Object.assign(node(), { threshold: {}, ratio: {}, attack: {}, release: {} }),
                            createOscillator: () => Object.assign(node(), {
                                frequency: {},
                                start(at) { at === undefined ? win.humming = true : win.tones.push(this.frequency.value); },
                                stop(at) { if (at === undefined) { win.humming = false; } }
                            })
                        };
                    };
                    win.buzzes = [];
                    Object.defineProperty(win.navigator, 'vibrate', { configurable: true, value: (pattern) => win.buzzes.push(pattern) });
                    Object.defineProperty(win, 'speechSynthesis', { configurable: true, value: {
                        speaking: false,
                        pending: false,
                        cancel: () => {},
                        speak: (utterance) => { win.spoken.push(utterance.text); utterance.onstart(); }
                    } });
                    if (before) { before(win); }
                }
            });
        }

        it('rock rings puts up each minute in turn', () => {
            visitWorkout('/training/rings/');
            cy.get('#primaryButton').click();
            cy.tick(3000);
            cy.get('#first_task').should('have.text', '3 pull ups');
            cy.get('body').should('have.class', 'green');
            cy.tick(45000);
            cy.get('#next').should('be.visible');
            cy.get('#first_task_preview').should('have.text', '10 second bent-arm hang');
            cy.tick(15000);
            cy.get('#first_task').should('have.text', '10 second bent-arm hang');
            cy.get('#elapsed').should('have.text', '01:00');
        });

        it('no hangs hangs, rests, shows the next rep, and finishes on the last hang', () => {
            visitWorkout('/training/nohangs/');
            // the info panel: example photos, then the routine a line a grip
            cy.get('.grips img').should('have.length', 4).each(($img) => expect($img[0].naturalWidth).to.be.greaterThan(0));
            cy.get('.grips figcaption').should('have.length', 4).first().should('have.text', 'Open Hand');
            cy.get('#routine tr').should('have.length', 6).first().should('have.text', 'Open Hand · 4 Fingers · 6 reps');

            // the main screen lists every grip, a dot a rep, before it starts
            cy.get('#hangs tr').should('have.length', 6).first().should('contain', 'Open Hand · 4 Fingers');
            cy.get('#hangs tr').first().find('.pip').should('have.length', 6);
            cy.get('#hangs .pip').should('have.length', 20);
            cy.get('#hangs tr.current, #hangs tr.done').should('not.exist');

            cy.get('#elapsed').should('have.text', '09:40');   // counts down what is left
            cy.get('#primaryButton').click();
            cy.tick(3000);
            cy.get('#first_task').should('have.text', 'Open Hand · 4 Fingers');
            cy.get('#first_rep').should('have.text', 'Rep 1 of 6');
            cy.get('#first_count').should('have.text', '10');
            cy.get('body').should('have.class', 'green');
            cy.get('#hangs tr').first().should('have.class', 'current');
            cy.get('#hangs .pip').first().should('have.class', 'hanging');

            cy.window().its('tones').should('deep.equal', [1760]);   // a ping as the hang starts
            cy.tick(10000);
            cy.get('#first_task').should('have.text', 'Rest, then');
            cy.get('#first_count').should('have.text', '20');
            cy.get('#first_rep').should('have.text', 'Rep 2 of 6');
            cy.get('#hangs .pip.done').should('have.length', 1);
            cy.get('#hangs .pip.hanging').should('not.exist');
            cy.get('body').should('not.have.class', 'green');
            cy.window().its('tones').should('deep.equal', [1760, 1760]);   // and as it ends
            cy.tick(15000);
            cy.get('body').should('have.class', 'red');
            cy.tick(5000);
            cy.get('#first_rep').should('have.text', 'Rep 2 of 6');
            cy.window().its('tones').should('deep.equal', [1760, 1760, 1320, 1320, 1320, 1760]);   // three beeps to go, then the next hang's ping

            // the rest after a grip's last hang greys it out and lights the next
            cy.tick(135000);
            cy.get('#first_rep').should('have.text', 'Rep 1 of 6');
            cy.get('#hangs tr').eq(0).should('have.class', 'done');
            cy.get('#hangs tr').eq(1).should('have.class', 'current');
            // named as it starts and not before
            cy.tick(15000);
            cy.get('#first_task').should('contain', 'Front 3');
            cy.window().its('spoken').should('include', 'Front 3, Open Hand').and('not.include', 'Next, Front 3, Open Hand')
                .and('not.include', 'Hang').and('not.include', 'Rest');

            // on to the half crimps
            cy.tick(300000);
            cy.get('#first_task').should('contain', 'Half Crimp · Front 2');

            // 20 reps of 30 seconds, less the rest after the last
            cy.tick(100000);
            cy.get('#elapsed').should('have.text', '00:00');
            cy.get('#endingDiv').should('be.visible');
            cy.get('#primaryButton').should('not.be.visible');
            cy.get('#first').should('not.be.visible');
            cy.get('#hangs tr.done').should('have.length', 6);
            cy.get('#hangs .pip.done').should('have.length', 20);
            // saved as it finishes, the stars and note saved over it
            cy.window().its('localStorage').invoke('getItem', 'noHangsLog').then((log) => {
                expect(JSON.parse(log)).to.have.length(1);
            });
            cy.get('#rate4').click();
            cy.get('#sessionComment').type('Easy.');
            cy.window().its('localStorage').invoke('getItem', 'noHangsLog').then((log) => {
                expect(JSON.parse(log)).to.have.length(1);
                expect(JSON.parse(log)[0]).to.include({ rating: 4, comment: 'Easy.' });
            });
            cy.get('#saveSession').click();
            cy.window().its('localStorage').invoke('getItem', 'noHangsLog').then((log) => {
                expect(JSON.parse(log)).to.have.length(1);
            });
            cy.get('#reset').click();
            cy.get('#primaryButton').should('contain', 'START SESSION');
            cy.get('#elapsed').should('have.text', '09:40');
            cy.get('#hangs tr.done, #hangs .pip.done').should('not.exist');
        });

        it('tabata remembers its settings, works, rests, and finishes on the last rep', () => {
            visitWorkout('/training/tabata/');
            // the classic: 8 reps of 20 on, 10 off, less the rest after the last
            cy.get('#elapsed').should('have.text', '03:50');
            cy.get('.todo .work').should('have.length', 8);   // a block a rep's work, a line its rest
            cy.get('.todo .rest').should('have.length', 7);
            tap(...times(2, '[data-setting="reps"][data-step="-1"]'));
            cy.get('#repsValue').should('have.text', '6');
            cy.get('#elapsed').should('have.text', '02:50');
            cy.get('.todo .work').should('have.length', 6);
            tap(...times(2, '[data-setting="rest"][data-step="-1"]'));
            cy.get('[data-setting="rest"][data-step="-1"]').should('be.disabled');   // no rest at all is the least
            cy.get('.todo .rest').should('not.exist');
            cy.get('.todo .gap').should('have.length', 5);   // still apart, with nothing between them
            tap(...times(2, '[data-setting="rest"][data-step="1"]'));
            cy.window().its('localStorage').invoke('getItem', 'tabataSettings').then((saved) => {
                expect(JSON.parse(saved)).to.deep.equal({ work: 20, rest: 10, reps: 6 });
            });
            visitWorkout('/training/tabata/');   // a fresh visit, the stubs and all
            cy.get('#repsValue').should('have.text', '6');
            cy.get('#elapsed').should('have.text', '02:50');

            cy.get('#primaryButton').click();
            cy.tick(3000);
            cy.get('#setup').should('not.be.visible');
            cy.get('#first_task').should('have.text', 'Work');
            cy.get('#first_rep').should('have.text', 'Rep 1 of 6');
            cy.get('body').should('have.class', 'green');
            cy.get('#timeline').should('have.attr', 'aria-valuetext', 'Rep 1 of 6');
            cy.get('#restBar').should('not.be.visible');
            cy.tick(19000);
            cy.window().its('buzzes').should('deep.equal', [[100, 80, 100]]);   // stop soon
            cy.tick(1000);
            cy.get('#first_task').should('have.text', 'Rest, then');
            cy.get('#first_rep').should('have.text', 'Rep 2 of 6');
            cy.get('body').should('not.have.class', 'green');
            cy.get('#timeline').should('have.attr', 'aria-valuenow', '20');
            // a red bar along the foot, filling through the 10 second rest
            cy.get('#restBar').should('be.visible').and('have.class', 'running').and('have.class', 'red')
                .and('have.attr', 'style').and('contain', '--rest-length: 10s');
            cy.get('#restBar').invoke('outerHeight').should('equal', 4);
            cy.tick(7000);
            cy.get('body').should('have.class', 'red');
            cy.tick(2000);
            cy.window().its('buzzes').should('deep.equal', [[100, 80, 100], [200]]);   // go soon
            cy.tick(1000);
            cy.get('body').should('have.class', 'green');
            cy.get('#restBar').should('not.be.visible');
            cy.get('#first_rep').should('have.text', 'Rep 2 of 6');
            cy.window().its('tones').should('deep.equal', [1760, 1760, 1320, 1320, 1320, 1760]);   // work, rest, three beeps, work
            cy.window().its('humming').should('equal', true);

            cy.tick(140000);
            cy.get('#elapsed').should('have.text', '00:00');
            cy.get('#endingDiv').should('be.visible');
            cy.get('#timeline').should('have.attr', 'aria-valuenow', '170');
            cy.get('.done').should('have.attr', 'style').and('contain', 'inset(0px 0% 0px 0px)');   // all of it solid
            cy.window().its('spoken').should('include', 'Last one').and('include', 'Done');
            cy.window().its('humming').should('equal', false);
            cy.get('#restBar').should('not.be.visible');
            cy.get('#kind-Other').should('be.checked');   // a classic Tabata counts as other unless changed
            cy.get('label[for="kind-Climbing"]').click();
            cy.get('#saveSession').click();
            cy.window().its('localStorage').invoke('getItem', 'tabataLog').then((log) => {
                expect(JSON.parse(log)).to.have.length(1);
                expect(JSON.parse(log)[0]).to.include({ work: 20, rest: 10, reps: 6, kind: 'Climbing' });
            });
            cy.get('#reset').click();
            cy.get('#setup').should('be.visible');
            cy.get('#elapsed').should('have.text', '02:50');
        });

        it('tabata in repeater mode: its own defaults, a named track a set, and plain Tabata kept apart', () => {
            visitWorkout('/training/tabata/');
            cy.get('[data-setting="sets"]').should('not.be.visible');
            cy.get('#repeaterMode').should('not.be.checked').check({ force: true });
            cy.get('#workValue').should('have.text', '7s');
            cy.get('#restValue').should('have.text', '3s');
            cy.get('#repsValue').should('have.text', '10');
            cy.get('#setsValue').should('be.visible').and('have.text', '6');
            cy.get('#setRestValue').should('have.text', '4:00');
            // 6 sets of 10 reps of 7 on, 3 off, less each set's last rest, and 5 rests of 4 minutes
            cy.get('#elapsed').should('have.text', '29:42');
            cy.get('.set-track').should('have.length', 6);
            cy.get('.set-track').first().find('.todo .work').should('have.length', 10);
            cy.get('.set-track').first().find('.todo .rest').should('have.length', 9);
            cy.get('[data-setting="setRest"][data-step="1"]').click();
            cy.get('#setRestValue').should('have.text', '4:15');   // 15 s a tap
            cy.get('.set-name-field').eq(1).type('Half crimp');
            visitWorkout('/training/tabata/');
            cy.get('#repeaterMode').should('be.checked');
            cy.get('#setRestValue').should('have.text', '4:15');
            cy.get('.set-name-field').eq(1).should('have.value', 'Half crimp');
            cy.get('#repeaterMode').uncheck({ force: true });
            cy.get('#repsValue').should('have.text', '8');
            cy.get('#elapsed').should('have.text', '03:50');
            cy.get('.set-track').should('have.length', 1);
            cy.get('.set-name-field').should('not.exist');
        });

        it('tabata runs a repeater session set by set, with the rest between sets', () => {
            visitWorkout('/training/tabata/');
            cy.get('#repeaterMode').check({ force: true });
            tap(...times(8, '[data-setting="reps"][data-step="-1"]'));
            tap(...times(4, '[data-setting="sets"][data-step="-1"]'));
            cy.get('#elapsed').should('have.text', '04:34');   // 2 x (7 + 3 + 7) + 240
            cy.get('.set-name-field').eq(0).type('Crimp');
            cy.get('.set-name-field').eq(1).type('Pinch');
            cy.get('#primaryButton').click();
            cy.tick(3000);
            cy.get('#first_task').should('have.text', 'Work');
            cy.get('#first_rep').should('have.text', 'Rep 1 of 2');
            cy.get('#first_set').should('be.visible').and('have.text', 'Set 1 of 2 · Crimp');
            cy.get('.set-track').eq(0).should('have.class', 'current').find('.set-label').should('have.text', 'Set 1 of 2 · Crimp');
            cy.get('#timeline').should('have.attr', 'aria-valuetext', 'Set 1 of 2, rep 1 of 2');
            cy.tick(7000);
            cy.get('#first_task').should('have.text', 'Rest, then');
            cy.get('#first_rep').should('have.text', 'Rep 2 of 2');
            cy.tick(10000);   // the second rep's work, and no rest after it
            cy.get('#first_task').should('have.text', 'Rest, then');
            cy.get('#first_rep').should('have.text', 'Set 2 of 2');
            cy.get('#first_set').should('have.text', 'Pinch');
            cy.window().its('spoken').should('include', 'Next, Pinch');
            cy.get('.set-track').eq(0).find('.done').should('have.attr', 'style').and('contain', 'inset(0px 0% 0px 0px)');
            cy.get('.set-track').eq(1).find('.done').should('have.attr', 'style').and('contain', 'inset(0px 100% 0px 0px)');
            cy.tick(237000);
            cy.get('body').should('have.class', 'red');
            cy.tick(3000);
            cy.get('body').should('have.class', 'green');
            cy.get('#first_set').should('have.text', 'Set 2 of 2 · Pinch');
            cy.get('.set-track').eq(1).should('have.class', 'current');
            cy.window().its('spoken').should('include', 'Last set');
            cy.tick(17000);
            cy.get('#elapsed').should('have.text', '00:00');
            cy.get('#endingDiv').should('be.visible');
            cy.get('#kind-Fingerboard').should('be.checked');
            cy.get('#saveSession').click();
            cy.window().its('localStorage').invoke('getItem', 'tabataLog').then((log) => {
                expect(JSON.parse(log)[0]).to.include({ work: 7, rest: 3, reps: 2, sets: 2, setRest: 240, kind: 'Fingerboard' });
            });
            cy.get('#log').should('contain', 'Repeaters').and('contain', '2 sets of 2 · 7s on, 3s off');
        });

        it('tabata saves named routines, opens, updates and deletes them, but not mid-session', () => {
            visitWorkout('/training/tabata/');
            cy.get('#repeaterMode').check({ force: true });
            cy.get('#saveRoutine').should('be.disabled');
            cy.get('#routineName').type('Max hangs');
            cy.get('#saveRoutine').should('be.enabled').click();
            cy.tick(100);
            cy.get('.toast').should('contain', 'Routine saved');
            cy.get('[data-setting="reps"][data-step="-1"]').click();
            cy.get('#routineName').clear().type('Short');
            cy.get('#saveRoutine').click();
            cy.get('[data-action="openSettings"]').click();
            cy.get('#routineList li').should('have.length', 2);
            cy.get('#routineList li').eq(0).should('contain', 'Max hangs').and('contain', '6 × 10 · 7s / 3s');
            cy.get('#routineList li').eq(1).should('contain', 'Short').and('contain', '6 × 9');
            cy.contains('.routine-open', 'Max hangs').click();
            cy.get('#settings').should('not.be.visible');
            cy.get('#repsValue').should('have.text', '10');
            cy.get('#routineName').should('have.value', 'Max hangs');
            // edited by saving it again under its name
            cy.get('[data-setting="reps"][data-step="1"]').click();
            cy.get('#saveRoutine').click();
            cy.tick(100);
            cy.get('.toast').should('contain', 'Routine updated');
            cy.get('[data-action="openSettings"]').click();
            cy.get('#routineList li').should('have.length', 2);
            cy.get('#routineList li').eq(0).should('contain', '6 × 11');
            cy.get('#routineList li').eq(1).find('.routine-bin').click();
            cy.tick(100);
            cy.get('.toast.danger').should('contain', 'Delete the Short routine?').find('.toast-reject').click();
            cy.tick(400);   // gone once it has faded
            cy.get('#routineList li').should('have.length', 2);   // Cancel keeps it
            cy.get('#routineList li').eq(1).find('.routine-bin').click();
            cy.tick(100);
            cy.get('.toast.danger .toast-confirm').click();
            cy.get('#routineList li').should('have.length', 1).and('contain', 'Max hangs');
            cy.get('nav .icon-cog').click();
            // a routine is opened with repeater mode off too
            cy.get('#repeaterMode').uncheck({ force: true });
            cy.get('[data-action="openSettings"]').click();
            cy.contains('.routine-open', 'Max hangs').click();
            cy.get('#repeaterMode').should('be.checked');
            cy.get('#repsValue').should('have.text', '11');
            cy.get('#primaryButton').click();
            cy.tick(3000);
            cy.get('[data-action="openSettings"]').click();
            cy.contains('.routine-open', 'Max hangs').click();
            cy.tick(100);
            cy.get('.toast.warn').should('contain', 'Reset the session to open a routine');
            cy.get('body').should('have.attr', 'data-state', 'running');
        });

        it('tabata reads settings and sessions saved when reps were called sets', () => {
            cy.visit(appUrl + '/training/tabata/', {
                onBeforeLoad(win) {
                    win.localStorage.setItem('tabataSettings', JSON.stringify({ work: 30, rest: 15, sets: 6 }));
                    win.localStorage.setItem('tabataLog', JSON.stringify([{ id: 1, date: '2026-09-11', work: 20, rest: 10, sets: 8, rating: 0 }]));
                }
            });
            cy.get('#repsValue').should('have.text', '6');
            cy.get('#workValue').should('have.text', '30s');
            cy.get('#log').should('contain', '8 reps');
        });

        it('tabata edits a saved session’s rating, note, title and kind, and nothing else', () => {
            const saved = { id: 1, date: '2026-09-11', work: 7, rest: 3, reps: 10, sets: 6, setRest: 240, seconds: 1500, rating: 2, comment: 'Tired' };
            visitWorkout('/training/tabata/');
            cy.window().then((win) => win.localStorage.setItem('tabataLog', JSON.stringify([saved])));
            visitWorkout('/training/tabata/');   // a fresh visit, the stubs and all
            cy.get('#log [data-log="edit"]').click({ force: true });
            cy.get('#endingDiv').should('be.visible');
            cy.get('#saveSession').should('have.text', 'UPDATE SESSION');
            cy.get('#sessionComment').should('have.value', 'Tired');
            cy.get('.rating-bar .active').should('have.length', 1).and('have.class', 'rating-2');
            cy.get('#kind-Fingerboard').should('be.checked');   // repeaters, saved before it had a kind
            cy.get('#sessionComment').clear().type('Strong today');
            cy.get('#sessionTitle').type('Half crimp');
            cy.get('#rate4').click();
            cy.get('label[for="kind-Climbing"]').click();
            cy.get('#saveSession').click();
            cy.get('body').should('have.attr', 'data-state', 'idle');
            cy.get('#saveSession').should('have.text', 'SAVE SESSION');
            cy.window().its('localStorage').invoke('getItem', 'tabataLog').then((log) => {
                let entries = JSON.parse(log);
                expect(entries[0].updated).to.be.a('number');   // when it was last saved, for a sync to compare
                delete entries[0].updated;
                expect(entries).to.deep.equal([Object.assign({}, saved,
                    { rating: 4, comment: 'Strong today', title: 'Half crimp', kind: 'Climbing' })]);
            });
            // not mid-session
            cy.get('#primaryButton').click();
            cy.tick(3000);
            cy.get('#log [data-log="edit"]').click({ force: true });
            cy.tick(100);
            cy.get('.toast.warn').should('contain', 'Reset the session to edit a saved one');
            cy.get('body').should('have.attr', 'data-state', 'running');
        });
    });

    /* Tindeq Arcade. Math.random() at 0 makes every wall a 3 second one, 9 m high at 3 m/s, so
       the course is known: the first wall at 5 s, a slab as its 2 kg is the least, so
       its face a metre up - where the hands go - is a little past it. A pull further
       off than leaping reach of that jumps, and one held catches the wall from 4.9 s.
       The second wall is 7.5 s on from topping the first. The game steps on
       Date.now(), so cy.tick() moves it on; the short wait after each lets a frame
       see the new time. */
    describe('Tindeq Arcade', function () {
        const gapsUrl = appUrl + '/training/gaps/';

        // Bluetooth there by default, as on this machine but not on CI, where the
        // page's warning that it can't connect would cover what a test taps
        function visitGaps(...extras) {
            cy.visit(gapsUrl, {
                onBeforeLoad(win) {
                    win.Math.random = () => 0;
                    Object.defineProperty(win.navigator, 'bluetooth', { configurable: true,
                        value: { requestDevice: () => Promise.reject(new win.Error('No device chosen')) } });
                    extras.forEach((extra) => extra(win));
                }
            });
        }
        // Holding the screen as a steady 5 kg, in a 2 kg wall's band, and letting go as none: a test
        // can't feather the rise and fall it really has
        const steadyHold = (win) => win.addEventListener('DOMContentLoaded', () => {
            win.eval('stepFakeKg = () => { fakeKg = holding ? 5 : 0; }');
        });
        function play(ms) {
            cy.tick(ms);
            cy.wait(50);
        }
        const hold = () => { cy.get('#course').trigger('pointerdown'); cy.wait(50); };
        const letGo = () => { cy.window().trigger('pointerup'); cy.wait(50); };
        const savedLog = () => cy.window().its('localStorage').invoke('getItem', 'gapsLog').then((log) => JSON.parse(log));
        const stateIs = (state) => cy.get('body').should('have.attr', 'data-state', state);
        const gameIs = (state) => cy.window().then((win) => expect(win.eval('game.state')).to.equal(state));
        const start = () => cy.get('#primaryButton').click();
        // A pull, on the Progressor of kg or on the screen, and let go
        function pullToStart(kg) {
            if (kg) { cy.window().then((win) => win.sendKg(kg)); cy.wait(50); } else { hold(); }
            play(100);
            if (kg) { cy.window().then((win) => win.sendKg(0)); cy.wait(50); } else { letGo(); }
        }
        // the rest of the walk back from the wall, waiting for the pull that starts it, then 2 s
        // back at the wall with none and the last fall
        function secondLife(kg) {
            play(4000);
            gameIs('waiting');
            pullToStart(kg);
            play(4500);
        }

        it('climbs a wall on a pull held from before it to the top, and runs into the next with none, twice', () => {
            visitGaps(steadyHold);
            cy.get('#score').should('have.text', '0');
            cy.get('#lives img[src$="heart-full.png"]').should('have.length', 2);
            start();
            stateIs('running');
            play(4500);
            hold();
            play(3600);
            // 3 s of a 2 kg wall
            cy.get('#score').should('have.text', '180');
            letGo();
            stateIs('running');
            play(10000);
            // the first fall: up again on the other arm, walking back from the wall
            gameIs('recovering');
            cy.window().then((win) => expect(win.eval('runnerPose().back')).to.equal(true));
            cy.get('#lives img[src$="heart-empty.png"]').should('have.length', 1);
            secondLife();
            stateIs('over');
            cy.get('#lives img[src$="heart-empty.png"]').should('have.length', 2);
            cy.get('.over h2').should('have.text', 'Game over');
            cy.get('#overBest').should('be.visible');
            cy.get('#overStats').invoke('text').should('equal', 'Score180Time0:26Walls1Coins0Climbed7 mPulled3 s');
            cy.get('#best').should('have.text', 'High score 180');
            cy.get('#restart, #share').should('be.visible');
            cy.get('#primaryButton, #forceButton, #pause').should('not.be.visible');
            savedLog().then((log) => {
                expect(log).to.have.length(1);
                expect(log[0]).to.include({ score: 180, seconds: 3, walls: 1, coins: 0, input: 'tap', maxPull: 20 });
            });
            // a run on the screen is in the Fake log
            cy.get('#log-tap').should('be.checked');
            cy.get('#log .log-entry').should('have.length', 1).and('contain', '180');
            // no stars for a game, and no Tindeq mark
            cy.get('#log .rating-face, #log .tindeq-mark').should('not.exist');
            // the rest of the run behind the note button, as the other apps' notes
            cy.get('#log .log-detail').should('not.exist');
            cy.get('#stats').should('contain.text', 'Highscore 180');
            cy.get('nav .icon-info').click();
            logNote().should('be.visible').and('contain', '1 wall · 3 s of pull · 0:26 played · held the screen');
            cy.get('label[for="log-tindeq"]').click();
            cy.get('#log').should('contain', 'No sessions saved yet.');
            cy.get('nav .icon-info').click();
            // and back to the start screen for another
            cy.get('#restart').click();
            stateIs('idle');
            cy.get('#primaryButton').should('be.visible');
            cy.get('#score').should('have.text', '0');
            cy.get('#lives img[src$="heart-full.png"]').should('have.length', 2);
        });

        // a touch screen by its coarse pointer
        function touch(coarse) {
            return (win) => {
                let real = win.matchMedia.bind(win);
                win.matchMedia = (query) => query.includes('pointer') ? { matches: coarse } : real(query);
            };
        }

        /* The max hang routine at a 5 kg max pull: walls of 3 and 4 kg that the steady 5 kg climbs,
           each 10 s of pull and 30 m high but the warm-ups of 7 and 5 s */
        const maxHangs = (win) => {
            win.localStorage.setItem('gapsMaxHang', 'true');
            win.localStorage.setItem('gapsMaxPull', '5');
        };

        it('runs the max hang routine an arm at a time with rests, never falling, once warmed up', () => {
            visitGaps(steadyHold, maxHangs);
            cy.get('#primaryButton').should('be.disabled');
            cy.get('#warmedUp').check();
            cy.get('#primaryButton').should('not.be.disabled');
            start();
            // how far through it is, by the time it should take: 1260 s of rests, 184 s of hangs and 25 s of running
            cy.get('#timer').should('have.text', '0% · 24:29 left');
            cy.window().then((win) => {
                expect(win.eval('game.coins.length')).to.equal(0);
                expect(win.eval('game.walls.some(wall => wall.wasps.length > 0)')).to.equal(false);
            });
            // at the foot of the first wall with no pull, it waits rather than falls
            play(7000);
            gameIs('running');
            cy.window().then((win) => expect(win.eval('game.stopped')).to.equal(true));
            hold();
            play(3000);
            gameIs('climbing');
            // pulling too hard still climbs, told to ease off
            cy.window().then((win) => win.eval('stepFakeKg = () => { fakeKg = holding ? 20 : 0; }'));
            play(1000);
            cy.window().then((win) => {
                expect(win.eval('game.grip')).to.equal('over');
                expect(win.eval('game.y')).to.be.within(9, 10.2);
                expect(win.eval('runnerPose().face')).to.equal('talk');
                win.eval('stepFakeKg = () => { fakeKg = holding ? 5 : 0; }');
            });
            // a dip just hangs
            letGo();
            play(2000);
            gameIs('climbing');
            hold();
            play(6100);
            cy.get('#best').should('have.text', '1 of 2 · Arm 2');
            letGo();
            play(3000);
            gameIs('running');
            hold();
            play(10100);
            // both arms done: a minute's rest, which a pull doesn't cut short
            cy.get('#best').should('have.text', '2 of 2 · Arm 1');
            play(30000);
            gameIs('running');
            cy.window().then((win) => expect(win.eval('game.restLeft')).to.be.within(25, 35));
            // on to the foot of the last hang, the pull still held, rather than playing 25 minutes through
            cy.window().then((win) => win.eval(`
                game.x = 1e6;
                extendCourse();
                game.next = game.cleared = game.hangs.length - 1;
                game.restLeft = 0;
                game.y = game.high = game.walls[game.next].base;
                game.x = game.walls[game.next].edge - 1;`));
            play(12000);
            stateIs('over');
            cy.get('.over h2').should('have.text', 'Routine done');
            cy.get('#timer').should('have.text', '100% · 0:00 left');
            cy.get('#overStats').invoke('text').should('contain', 'Hangs20');
            cy.get('#overBest').should('not.be.visible');
            savedLog().then((log) => {
                expect(log).to.have.length(1);
                expect(log[0]).to.include({ routine: 'maxHang', walls: 20, input: 'tap', maxPull: 5 });
            });
            cy.get('#log .log-entry').should('have.length', 1).and('contain', 'Max hangs');
            // not a score for the game to beat
            cy.window().then((win) => expect(win.eval('bestScore("tap")')).to.equal(0));
        });

        it('falls off on a pull let go on the wall, gets up on the other arm, and logs the height it reached', () => {
            visitGaps(steadyHold);
            start();
            play(4500);
            hold();
            play(2000);
            // the score is the height times the kg, as it is climbed
            cy.get('#score').invoke('text').should('match', /^[1-9][\d,]*$/);
            // the pull dropping away, then dipGrace, then the fall
            letGo();
            play(2500);
            gameIs('recovering');
            // back from the wall it waits, for as long as it takes, for a pull
            play(4000);
            gameIs('waiting');
            play(5000);
            gameIs('waiting');
            hold();
            play(100);
            gameIs('running');
            // and a pull kept on climbs the wall again
            play(2500);
            gameIs('climbing');
            letGo();
            play(2500);
            stateIs('over');
            cy.get('.over h2').should('have.text', 'Game over');
            cy.get('#overStats').invoke('text').should('match', /^Score[1-9][\d,]*Time0:\d\dWalls0/);
            savedLog().then((log) => {
                expect(log[0]).to.include({ walls: 0 });
                expect(log[0].score).to.be.above(0);
            });
        });

        /* Level 2 with Math.random() at 0: walls of 2 s, 6 m high, 54 m of flat before each, and in
           the first flat gaps 0.8 m wide from 6 m, 12.8 m and every 6.8 m on. The runner's middle is
           past the first's lip at 2.2 s; a gap takes 0.6 s to fall, 0.4 s hanging and 1.2 s to climb out. */
        const level2 = (win) => win.localStorage.setItem('gapsStartLevel', '2');
        it('keeps the max pull between visits', () => {
            visitGaps();
            cy.get('#maxPull').should('have.value', '20');
            cy.get('nav .icon-cog').click();
            cy.get('#maxPull').clear().type('25').trigger('change');
            cy.reload();
            cy.get('#maxPull').should('have.value', '25');
        });

        it('connects a Progressor, zeroes and starts it, and climbs on its pull', () => {
            visitGaps(fakeProgressor);
            cy.get('#connect').should('be.visible').click();
            cy.window().its('written').should('deep.equal', [100, 111, 101]);   // tare, battery, then start measuring
            cy.get('#connect').should('not.be.visible');
            cy.get('#force').should('be.visible');
            cy.get('#pullHint').should('have.text', 'Pull 5 kg to start');
            cy.window().then((win) => win.sendKg(5));
            cy.get('#forceText').should('have.text', '5.0 kg');
            cy.get('#forceFill').should('have.class', 'over');
            cy.window().then((win) => win.sendKg(0));

            start();
            play(4500);
            cy.window().then((win) => win.sendKg(5));
            cy.wait(50);
            play(3600);
            cy.get('#score').should('have.text', '180');
            cy.window().then((win) => win.sendKg(0.5));   // under half the wall's kg is letting go
            cy.wait(50);
            play(10000);
            secondLife(6);
            cy.get('body').should('have.attr', 'data-state', 'over');
            savedLog().its(0).should('include', { input: 'tindeq', maxPull: 20, peakKg: 5 });
            cy.get('#overStats').should('contain', 'Max pull5 kg');
            cy.get('#log-tindeq').should('be.checked');
            cy.get('#log .log-entry').should('have.length', 1);
            cy.get('#log .rating-face, #log .tindeq-mark').should('not.exist');

            // the pull through the run, a line an arm
            cy.get('#forceButton').should('be.visible').click();
            cy.get('#forces').should('be.visible');
            cy.get('#forceGraph polyline.arm-1').should('have.length', 1);
            cy.get('#forceGraph polyline.arm-2').should('have.length', 1);
            cy.window().then((win) => {
                expect(win.eval('game.forces[0].map(([, kg]) => kg)')).to.deep.equal([5, 0.5]);
                expect(win.eval('game.forces[1].map(([, kg]) => kg)')).to.deep.equal([6, 0]);
            });
            cy.get('#forces .close').click();

            // and back to the connect button on the start screen if it goes
            cy.get('#restart').click();
            cy.window().then((win) => win.progressorDevice.dispatchEvent(new win.Event('gattserverdisconnected')));
            cy.get('#connect').should('be.visible');
            cy.tick(100);
            cy.get('.toast').should('contain', 'The Progressor disconnected');
        });

        it('keeps the best of the runs on a Progressor apart from those on the screen', () => {
            visitGaps((win) => {
                fakeProgressor(win);
                win.localStorage.setItem('gapsLog', JSON.stringify([
                    { id: 1, date: '2026-10-01', score: 5000, input: 'tap', maxPull: 20 },
                    { id: 2, date: '2026-10-02', score: 800, input: 'tindeq', maxPull: 20 }]));
            });
            cy.get('#best').should('have.text', 'High score 5,000');
            cy.get('#connect').click();
            cy.get('#best').should('have.text', 'High score 800');
            cy.get('nav .icon-info').click();
            cy.get('#log-tindeq').should('be.checked');
            cy.get('#log .log-entry').should('have.length', 1).and('contain', '800');
            cy.get('#stats').should('contain.text', 'Highscore 800');
            cy.get('label[for="log-tap"]').click();
            cy.get('#log .log-entry').should('have.length', 1).and('contain', '5,000');
            cy.get('#stats').should('contain.text', 'Highscore 5,000');
        });

        it('sets the Progressor up from under the cog, and says how it is', () => {
            visitGaps(fakeProgressor);
            cy.get('nav .icon-cog').click();
            cy.get('#progressorStatus').should('have.attr', 'data-status', 'off');
            cy.get('#progressorStatusText').should('have.text', 'Not connected');
            cy.get('#progressorSteps li').should('have.length', 4);
            cy.get('#disconnect, #tare, #progressorDetail').should('not.be.visible');

            cy.get('#settingsConnect').click();
            cy.get('#progressorStatus').should('have.attr', 'data-status', 'connected');
            cy.get('#progressorStatusText').should('have.text', 'Connected');
            cy.get('#progressorSteps, #settingsConnect').should('not.be.visible');
            cy.window().then((win) => { win.sendBattery(3950); win.sendKg(7.25); });
            cy.get('#progressorDetail').should('have.text', 'Progressor_1234 · battery 3.95 V · reading 7.3 kg');

            cy.get('#tare').click();
            // tared stopped, then started again
            cy.window().its('written').should('deep.equal', [100, 111, 101, 102, 100, 101]);

            // a disconnect asked for: stop measuring first, and no warning
            cy.get('#disconnect').click();
            cy.window().its('written').should('deep.equal', [100, 111, 101, 102, 100, 101, 102]);
            cy.get('#progressorStatusText').should('have.text', 'Not connected');
            cy.get('#settingsConnect').should('be.visible');
            cy.tick(100);
            cy.get('.toast').should('not.contain', 'disconnected');
        });

        // A stand-in PullForce meter: it notifies kg as text
        function fakePullForce(win) {
            win.written = [];
            let data = new win.EventTarget();
            data.startNotifications = () => Promise.resolve();
            let control = { writeValue: (bytes) => { win.written.push(bytes[0]); return Promise.resolve(); } };
            let service = { getCharacteristic: (uuid) => Promise.resolve(uuid.startsWith('6e400002') ? data : control) };
            let device = new win.EventTarget();
            device.name = 'PullForce';
            device.gatt = {
                connected: false,
                connect: () => { device.gatt.connected = true; return Promise.resolve({ getPrimaryService: () => Promise.resolve(service) }); },
                disconnect: () => { device.gatt.connected = false; device.dispatchEvent(new win.Event('gattserverdisconnected')); }
            };
            win.sendText = (text) => {
                data.value = new DataView(new win.TextEncoder().encode(text).buffer);
                data.dispatchEvent(new win.Event('characteristicvaluechanged'));
            };
            Object.defineProperty(win.navigator, 'bluetooth', { configurable: true,
                value: { requestDevice: (options) => { win.pickerOptions = options; return Promise.resolve(device); } } });
        }

        it('connects a PullForce meter as well, zeroes it and reads its force', () => {
            visitGaps(fakePullForce);
            cy.get('nav .icon-cog').click();
            cy.get('#settingsConnect').click();
            cy.get('#progressorStatus').should('have.attr', 'data-status', 'connected');
            cy.window().its('written').should('deep.equal', [116]);   // "t", and no start or battery
            cy.window().then((win) => {
                expect(win.pickerOptions.filters).to.deep.include({ namePrefix: 'Progressor' });
                expect(win.pickerOptions.filters).to.deep.include({ services: ['6e400001-8a3c-4b7e-9f2d-1c5a7b3e9d01'] });
                win.sendText('7.25');
            });
            cy.get('#progressorDetail').should('have.text', 'PullForce · reading 7.3 kg');

            cy.get('#tare').click();
            cy.window().its('written').should('deep.equal', [116, 116]);

            cy.get('#disconnect').click();
            cy.get('#progressorStatusText').should('have.text', 'Not connected');
            cy.window().its('written').should('deep.equal', [116, 116]);
        });

    });

    describe('Bouldering session', function () {
        const boulderUrl = appUrl + '/training/boulder/';

        it('counts the boulders and names the hardest', () => {
            cy.visit(boulderUrl);
            cy.get('#primaryButton').click();
            cy.get('#row-V3 .grade-add').click();
            cy.get('#row-V3 .grade-add').click();
            cy.get('#row-V7 .grade-add').click();
            cy.get('#climbCount').should('have.text', '3');
            cy.get('#summary').should('contain', 'V7');
            cy.get('#row-V3 .grade-count').should('have.text', '2');
        });

        it('cannot finish a session with no climbs or falls', () => {
            cy.visit(boulderUrl);
            cy.get('#primaryButton').click();
            cy.get('#finishButton').should('be.disabled');
            cy.get('#row-V3 .grade-add').click();
            cy.get('#finishButton').should('not.be.disabled');
            cy.get('#row-V3 .grade-minus').click();
            cy.get('#finishButton').should('be.disabled');
            cy.get('nav .icon-cog').click();
            cy.get('#trackFalls').check({ force: true });
            cy.get('nav .icon-cog').click();
            cy.get('#ascent-V3 .ascent-open').click();
            cy.get('#ascent-V3 [data-style="fall"]').click();
            cy.get('#finishButton').should('not.be.disabled');
            cy.reload();
            cy.get('#finishButton').should('not.be.disabled');
        });

        it('back from the summary, RESET keeps the session in the log as it is by then and DELETE SAVE takes it out', () => {
            const saved = (win) => JSON.parse(win.localStorage.getItem('boulderLog') || '[]');
            cy.visit(boulderUrl);
            cy.get('#primaryButton').click();
            cy.get('#discard').should('be.visible').and('contain', 'DISCARD');
            cy.get('#storedActions').should('not.be.visible');
            tap('#row-V3 .grade-add');
            finish();
            cy.get('#summaryBack').click();
            cy.get('#discard').should('not.be.visible');
            cy.get('#resetStored').should('be.visible');
            cy.get('#deleteSave').should('be.visible');
            // still there after a reload
            cy.reload();
            cy.get('#deleteSave').should('be.visible');
            tap('#row-V4 .grade-add', '#resetStored');
            cy.get('body').should('have.attr', 'data-state', 'idle');
            cy.window().then((win) => expect(saved(win).map((entry) => entry.climbs)).to.deep.equal([['V3', 'V4']]));

            cy.tick(60000);   // a session's id is when it started
            cy.get('#primaryButton').click();
            cy.get('#discard').should('be.visible');
            tap('#row-V5 .grade-add');
            finish();
            cy.get('#summaryBack').click();
            cy.get('#deleteSave').click();
            cy.tick(100);
            cy.get('.toast.danger .toast-confirm').should('have.text', 'DELETE').click();
            cy.get('body').should('have.attr', 'data-state', 'idle');
            cy.window().then((win) => expect(saved(win).map((entry) => entry.climbs)).to.deep.equal([['V3', 'V4']]));
        });

        it('takes one back with the minus beside the grade', () => {
            cy.visit(boulderUrl);
            cy.get('#primaryButton').click();
            // nothing climbed at that grade, so there is nothing to take back
            cy.get('#row-V4 .grade-minus').should('be.disabled');
            cy.get('#row-V4 .grade-add').click();
            cy.get('#row-V4 .grade-minus').click();
            cy.get('#climbCount').should('have.text', '0');
            cy.get('#row-V4 .grade-minus').should('be.disabled');
        });

        // the wall labels its problems in one system and the climber often thinks
        // in another, so the tiles have to be able to swap over
        it('renames the grades when the system is changed', () => {
            cy.visit(boulderUrl);
            cy.get('#primaryButton').click();
            cy.get('#row-V3 .route-grade').should('have.text', 'V3');
            cy.get('#system-font').check({ force: true });
            cy.get('#row-V3').should('not.exist');
            cy.get('#row-f6A .route-grade').should('have.text', 'f6A');
            cy.get('#row-f6A .route-colour').should('contain', 'V3');
            cy.get('#row-f6A\\+ .route-grade').should('have.text', 'f6A+');
            cy.get('#row-f6A\\+ .route-colour').should('contain', 'V3');
            cy.get('#system-british').check({ force: true });
            cy.get('#row-V3 .route-grade').should('have.text', '5a');
            // a boulder on it, the session keeps its ladder and is named the new way
            cy.get('#row-V3 .grade-add').click();
            cy.get('#system-font').check({ force: true });
            cy.get('#row-V3 .route-grade').should('have.text', 'f6A');
        });

        it('logs Font grades one by one, plus grades and all, and reopens a session on them', () => {
            cy.visit(boulderUrl, { onBeforeLoad: (win) => win.localStorage.setItem('boulderGradeSystem', 'font') });
            cy.get('#primaryButton').click();
            cy.get('#row-f6B .grade-add').click();
            cy.get('#row-f6B\\+ .grade-add').click();
            cy.get('#row-f6B\\+ .grade-add').click();
            cy.get('#climbCount').should('have.text', '3');
            cy.get('#summary').should('contain', 'Hardest: f6B+');
            finish();
            cy.get('#saveSession').click();
            cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('boulderLog'))[0].climbs).to.deep.equal(['f6B', 'f6B+', 'f6B+']));
            // reopened in V, it is still on Font's ladder as it was logged
            cy.get('nav .icon-cog').click();
            cy.get('#system-hueco').check({ force: true });
            cy.get('nav .icon-cog').click();
            cy.get('nav .icon-info').click();
            logEdit().click();
            cy.get('#row-f6B\\+ .grade-count').should('have.text', '2');
            cy.get('#row-f6B\\+ .route-grade').should('have.text', 'f6B+');
        });

        it('splits 4 to 5+ into 4a to 5c when the setting is on', () => {
            cy.visit(boulderUrl, { onBeforeLoad: (win) => win.localStorage.setItem('boulderSplitLow', 'false') });
            cy.get('#primaryButton').click();
            cy.get('label[for="tab-sport"]').click();
            cy.get('[id="row-5+"] .grade-add').click();
            cy.get('nav .icon-cog').click();
            cy.get('#splitLow').check({ force: true });
            cy.get('nav .icon-cog').click();
            // the two it gains are on show, and 7c is still at the top
            cy.get('#grades .route-grade').then(($grades) => {
                expect([...$grades].map((grade) => grade.textContent)).to.deep.equal(
                    ['4a', '4b', '4c', '5a', '5b', '5c', '6a', '6b', '6c', '7a', '7b', '7c']);
            });
            cy.get('#row-4c .grade-add').click();
            // the 5+ from before still counts, and still outranks 4c
            cy.get('#climbCount').should('have.text', '2');
            cy.get('#summary').should('have.text', 'Hardest: 5+');
            cy.get('#row-5c .grade-add').click();
            cy.get('#summary').should('have.text', 'Hardest: 5c');
            cy.window().then((win) => expect(win.localStorage.getItem('boulderSplitLow')).to.equal('true'));
            // and off again
            cy.get('nav .icon-cog').click();
            cy.get('#splitLow').uncheck({ force: true });
            cy.get('nav .icon-cog').click();
            cy.get('#grades .route-grade').first().should('have.text', '4');
            cy.get('#grades .route-grade').should('have.length', 10);
        });

        it('adds plus grades from 6a up when the setting is on', () => {
            cy.visit(boulderUrl);
            cy.get('#primaryButton').click();
            cy.get('label[for="tab-sport"]').click();
            cy.get('nav .icon-cog').click();
            cy.get('#plusGrades').check({ force: true });
            cy.get('nav .icon-cog').click();
            // still as far as 7c
            cy.get('#grades .route-grade').then(($grades) => {
                expect([...$grades].map((grade) => grade.textContent)).to.deep.equal(
                    ['4a', '4b', '4c', '5a', '5b', '5c', '6a', '6a+', '6b', '6b+', '6c', '6c+', '7a', '7a+', '7b', '7b+', '7c']);
            });
            cy.get('[id="row-6b+"] .grade-add').click();
            cy.get('#row-6b .grade-add').click();
            cy.get('#summary').should('have.text', 'Hardest: 6b+');
            cy.window().then((win) => expect(win.localStorage.getItem('boulderPlusGrades')).to.equal('true'));
            // and off again: the 6b+ still counts
            cy.get('nav .icon-cog').click();
            cy.get('#plusGrades').uncheck({ force: true });
            cy.get('nav .icon-cog').click();
            cy.get('#grades .route-grade').should('have.length', 12);
            cy.get('#climbCount').should('have.text', '2');
        });

        // an old session with an 8A on it has to be editable, ladder or no ladder
        it('logs sport climbs on a ladder of their own', () => {
            cy.visit(boulderUrl);
            cy.get('#primaryButton').click();
            cy.get('#row-V3 .grade-add').click();
            cy.get('label[for="tab-sport"]').click();
            // low grades split out by default, then whole grades from 6a, as far as 7c to start with
            cy.get('#grades .route-grade').then(($grades) => {
                expect([...$grades].map((grade) => grade.textContent))
                    .to.deep.equal(['4a', '4b', '4c', '5a', '5b', '5c', '6a', '6b', '6c', '7a', '7b', '7c']);
            });
            cy.get('#splitLow').should('be.checked');
            cy.get('#row-6b .grade-add').click();
            cy.get('#row-6b .grade-add').click();
            cy.get('#climbCount').should('have.text', '2');
            cy.get('#countNoun').should('have.text', 'sport climbs');
            cy.get('#summary').should('have.text', 'Hardest: 6b · 1 boulder');
            // the boulder is still there on the other ladder
            cy.get('label[for="tab-boulder"]').click();
            cy.get('#row-V3 .grade-count').should('have.text', '1');
            cy.get('#summary').should('have.text', 'Hardest: V3 · 2 sport climbs');
        });

        it('saves the sport climbs with the boulders and reopens them', () => {
            cy.visit(boulderUrl);
            cy.get('#primaryButton').click();
            cy.get('#row-V3 .grade-add').click();
            cy.get('label[for="tab-sport"]').click();
            cy.get('#row-6b .grade-add').click();
            cy.get('#row-7a .grade-add').click();
            finish();
            cy.get('#saveSession').click();
            cy.get('#log').should('contain', '1 boulder, 2 sport climbs').and('contain', 'hardest V3 · 7a');
            cy.window().then((win) => {
                let saved = JSON.parse(win.localStorage.getItem('boulderLog'))[0];
                expect(saved.climbs).to.deep.equal(['V3']);
                expect(saved.sport).to.deep.equal(['6b', '7a']);
            });
            logEdit().click();
            cy.get('#row-V3 .grade-count').should('have.text', '1');
            cy.get('label[for="tab-sport"]').click();
            cy.get('#row-7a .grade-count').should('have.text', '1');
        });

        it('saves a session with a note and reopens it for editing', () => {
            cy.visit(boulderUrl);
            cy.get('#primaryButton').click();
            cy.get('#row-V2 .grade-add').click();
            finish();
            cy.get('#rate4').click();
            cy.get('#sessionComment').type('Slabby.');
            cy.get('#saveSession').click();
            cy.get('#log').should('contain', '1 boulder').and('contain', 'hardest V2');
            logNote().should('be.visible').and('contain', 'Slabby.');
            // big enough to hit with a thumb, not just the word
            ['edit', 'delete'].forEach((action) => {
                cy.get(`#log [data-log="${action}"]`).then(($button) => {
                    const box = $button[0].getBoundingClientRect();
                    expect(box.width).to.be.at.least(30);
                    expect(box.height).to.be.at.least(36);
                });
            });
            logEdit().click();
            cy.get('#climbCount').should('have.text', '1');
            cy.get('#sessionComment').should('have.value', 'Slabby.');
            cy.get('#saveSession').should('have.text', 'UPDATE SESSION');
        });

        it('takes a note before finishing and keeps it through a reload', () => {
            cy.visit(boulderUrl);
            cy.get('#primaryButton').click();
            cy.get('#rate1').should('be.visible');   // the rating with the note, as it runs
            cy.get('#saveSession').should('not.be.visible');
            cy.get('#sessionComment').should('be.visible').type('Crimpy.');
            cy.reload();
            cy.get('#sessionComment').should('have.value', 'Crimpy.');
            cy.get('#commentCountLine').should('not.be.visible');
            cy.get('#sessionComment').clear().invoke('val', 'a'.repeat(249)).trigger('input');
            cy.get('#commentCountLine').should('not.be.visible');
            cy.get('#sessionComment').invoke('val', 'a'.repeat(250)).trigger('input');
            cy.get('#commentCountLine').should('be.visible').and('have.text', '250/300').and('not.have.class', 'full');
            cy.get('#sessionComment').invoke('val', 'a'.repeat(300)).trigger('input');
            cy.get('#commentCountLine').should('have.text', '300/300').and('have.class', 'full');
            cy.get('#sessionComment').clear().type('Crimpy.');
            cy.get('#commentCountLine').should('not.be.visible');
            cy.get('#row-V2 .grade-add').click();
            cy.get('#rate3').click();
            finish();
            cy.get('#saveSession').click();
            logNote().should('be.visible').and('contain', 'Crimpy.');
            cy.get('nav .icon-info').click();
            cy.get('#primaryButton').click();
            cy.get('#sessionComment').should('have.value', '');
        });

        it('saves an optional title of 24 characters at most, keeps it through a reload and reopens it', () => {
            cy.visit(boulderUrl);
            cy.get('#primaryButton').click();
            cy.get('#sessionTitle').should('have.attr', 'maxlength', '24').type('<b>Bold</b> limit session go');
            cy.get('#sessionTitle').should('have.value', '<b>Bold</b> limit sessio');
            cy.reload();
            cy.get('#sessionTitle').should('have.value', '<b>Bold</b> limit sessio');
            cy.get('#row-V2 .grade-add').click();
            finish();
            cy.get('#saveSession').click();
            // over what the app makes of it, and as typed rather than as markup
            cy.get('#log .log-title').should('have.text', '<b>Bold</b> limit sessio');
            cy.get('#log .log-title b').should('not.exist');
            logEdit().click();
            cy.get('#sessionTitle').should('have.value', '<b>Bold</b> limit sessio');
            cy.get('#sessionTitle').clear();
            finish();   // reopened, it is running again: SAVE is under FINISH
            cy.get('#saveSession').click();
            cy.get('#log .log-title').should('not.exist');
            cy.window().then((win) => {
                expect(JSON.parse(win.localStorage.getItem('boulderLog'))[0]).not.to.have.property('title');
            });
        });

        // 5 climbs to V6 over 30 days ago, 2 to V3 this month
        it('puts the start and finish right when saving, and again when reopened', () => {
            cy.visit(boulderUrl);
            cy.get('#primaryButton').click();
            cy.get('#sessionStart').should('not.exist');   // not until FINISH
            cy.get('#row-V2 .grade-add').click();
            cy.get('#finishButton').click();
            // the times first, on their own
            cy.get('#summaryCharts, #saveSession').should('not.be.visible');
            cy.get('#sessionStart').should('be.visible').and('have.value', '12:00');   // the frozen clock's midday
            cy.get('#sessionStart').invoke('val', '10:00').trigger('change');
            cy.get('#sessionFinish').invoke('val', '12:15').trigger('change');
            cy.get('#sessionLengthShown').should('have.text', '2h 15m');
            cy.get('#summaryNext').click();
            cy.get('#sessionStart').should('not.be.visible');   // and not on the rest of the summary
            cy.get('#saveSession').click();
            cy.get('#log').should('contain', '2h 15m');
            cy.window().then((win) => {
                expect(JSON.parse(win.localStorage.getItem('boulderLog'))[0].minutes).to.equal(135);
            });
            logEdit().click();
            // reopened, they wait for FINISH as a new one's do
            cy.get('#sessionStart').should('not.be.visible');
            cy.get('#finishButton').click();
            cy.get('#sessionStart').should('be.visible').and('have.value', '10:00');
            cy.get('#sessionFinish').should('have.value', '12:15');
            cy.get('#sessionLengthShown').should('have.text', '2h 15m');
            cy.get('#sessionStart').invoke('val', '10:30').trigger('change');
            cy.get('#sessionStart').should('have.value', '10:30');
            cy.get('#sessionStart').invoke('val', '10:00').trigger('change');
            cy.get('#sessionFinish').invoke('val', '09:30').trigger('change');   // before the start: the next morning
            cy.get('#sessionLengthShown').should('have.text', '23h 30m');
            cy.get('#sessionFinish').invoke('val', '13:00').trigger('change');
            cy.get('#summaryNext').click();
            cy.get('#saveSession').click();
            cy.window().then((win) => {
                expect(JSON.parse(win.localStorage.getItem('boulderLog'))[0].minutes).to.equal(180);
            });
        });

        it('takes a start and finish for a reopened session that was saved without them', () => {
            cy.visit(boulderUrl, {
                onBeforeLoad(win) {
                    win.localStorage.setItem('boulderLog', JSON.stringify([{ id: 1, date: '2026-09-01', climbs: ['V3'], sport: [], rating: 0 }]));
                }
            });
            cy.get('[data-action="openInfoBox"]').click();
            logEdit().click();
            cy.get('#discard').should('have.text', 'CANCEL EDIT');   // a saved session is only being edited, not thrown away
            cy.get('#sessionStart').should('not.exist');
            cy.get('#finishButton').click();
            cy.get('#sessionStart').should('be.visible').and('have.value', '');
            cy.get('#sessionFinish').should('have.value', '');
            cy.get('#sessionStart').invoke('val', '18:00').trigger('change');
            cy.get('#sessionFinish').invoke('val', '19:45').trigger('change');
            cy.get('#sessionLengthShown').should('have.text', '1h 45m');
            cy.get('#summaryNext').click();
            cy.get('#saveSession').click();
            cy.get('#sessionStart').should('not.be.visible');   // gone with the session
            cy.get('nav .icon-info').click();
            cy.get('#primaryButton').click();
            cy.get('#discard').should('have.text', 'DISCARD');   // and a new one discards
            cy.window().then((win) => {
                let saved = JSON.parse(win.localStorage.getItem('boulderLog'))[0];
                expect(saved.minutes).to.equal(105);
                expect(saved.start).to.equal(Date.parse('2026-09-01T18:00'));
            });
        });

        it('sums up the session at FINISH against the last one, back to it with BACK, and shares the lot', () => {
            cy.visit(boulderUrl, {
                onBeforeLoad(win) {
                    win.localStorage.setItem('boulderLog', JSON.stringify([
                        { id: 1, date: '2026-09-01', climbs: ['V3', 'V3', 'V5'], sport: [], rating: 0 },
                        { id: 2, date: '2026-08-01', climbs: ['V1'], rating: 0 }
                    ]));
                }
            });
            cy.get('#primaryButton').click();
            tap('#row-V3 .grade-add', '#row-V4 .grade-add');
            finish();
            cy.get('#finishSummary').should('be.visible');
            cy.get('#summaryName').should('have.text', 'Gym Session');
            cy.get('#summaryHeart').should('be.empty');   // no watch
            cy.get('#summaryCharts > div').first().should('have.id', 'summaryClimbs');   // above the heart rate
            cy.get('#summaryClimbs figure').should('have.length', 1);   // no sport climbs, now or last time
            cy.get('#summaryClimbs figcaption').should('have.text', 'Bouldering');
            cy.get('#summaryClimbs .summary-total').should('have.text', '2 boulders · 3 last session');   // the 1 Sep one, not August's
            cy.get('#summaryClimbs .bar').should('have.length', 2);
            cy.get('#summaryClimbs line.before').should('have.length', 2);   // V3 and V5 last time
            cy.get('#summaryClimbs .legend').should('contain', 'Last session');
            cy.get('#summaryActions #saveSession').scrollIntoView().should('be.visible').and('have.text', 'DONE');
            cy.get('#summaryBack').should('have.text', 'Back').and('have.class', 'link-button');
            cy.get('#saveSession').then((done) => cy.get('#summaryBack').should((back) => expect(back[0].getBoundingClientRect().top).to.be.at.least(done[0].getBoundingClientRect().bottom)));   // under DONE
            cy.get('#summaryTimes').should('not.be.visible');   // asked first, and done with
            cy.get('#shareSummary').should('not.exist');   // shared from the icon by the name
            // nothing put in yet, so the fields themselves
            cy.get('#summaryNotes').should('not.be.visible');
            cy.get('#sessionTitle').should('be.visible');

            cy.get('[data-action="backToSession"]').click();
            cy.get('body').should('have.attr', 'data-state', 'running');
            cy.get('#sessionHolder #endingDiv').should('exist');
            tap('#row-V4 .grade-add');
            finish();
            cy.get('#summaryClimbs .summary-total').should('have.text', '3 boulders · 3 last session');

            cy.get('#sessionTitle').type('Crimpy');
            cy.get('#rate4').click();
            cy.window().then((win) => {
                win.gtag = cy.stub().as('gtag');
                Object.defineProperty(win.navigator, 'canShare', { configurable: true, value: () => true });
                Object.defineProperty(win.navigator, 'share', { configurable: true, value: cy.stub().as('share').resolves() });
            });
            cy.get('#finishSummary h2 .summary-share-icon').should('have.attr', 'aria-label', 'Share the summary').click();
            cy.get('@share').should((share) => {
                expect(share).to.have.been.calledOnce;
                let file = share.firstCall.args[0].files[0];
                expect(file.type).to.equal('image/png');
                expect(file.name).to.equal('gym-session-2026-09-13.png');
                expect(file.size).to.be.greaterThan(1000);
            });
            cy.get('@gtag').should('have.been.calledWith', 'event', 'summary_shared', { app: 'Gym Session' });

            // put in, they read back with a pencil to change them
            cy.get('#summaryBack').click();
            cy.get('#finishSummary').should('not.be.visible');
            cy.get('#rate4').should('be.visible').and('have.class', 'active');   // the rating on screen as the session runs
            finish();
            cy.get('#summaryNotes').should('be.visible').and('contain', 'Crimpy').find('.rating-face.rating-4').should('exist');
            cy.get('#sessionTitle').should('not.be.visible');
            cy.get('#summaryNotes .summary-edit').click();
            cy.get('#sessionTitle').should('be.visible').and('have.value', 'Crimpy');

            cy.get('#saveSession').click();
            cy.get('#finishSummary').should('not.be.visible');
            cy.get('#sessionHolder #endingDiv #saveSession').should('exist');
            // the log opens on it, its row pulsing
            cy.get('#log .log-entry').first().should('have.class', 'log-new');
            cy.get('#log .log-entry.log-new').should('have.length', 1);
            cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('boulderLog'))).to.have.length(3));
        });

        describe('On a Bangle.js watch', function () {
            function connect() {
                cy.get('#primaryButton').click();
                cy.get('#watchBar').should('not.be.visible');   // until switched on under the cog
                connectWatch();
                cy.get('#watchSwitch').should('be.checked');
            }

            it('puts Climb Log on the watch, opens it and sends the grades', () => {
                cy.visit(boulderUrl, { onBeforeLoad: (win) => fakeBangle(win, (expression) => expression.includes('mplog.info') ? undefined : 1) });
                connect();
                cy.window().then((win) => {
                    expect(win.asked.some((expression) => expression.startsWith('require("Storage").write("mplog.app.js",'))).to.equal(true);
                    expect(win.asked.some((expression) => expression.startsWith('require("Storage").write("mplog.info",'))).to.equal(true);
                    expect(win.ran).to.include('load("mplog.app.js")');
                    let state = lastState(win);
                    expect(state).to.include({ s: 'running', l: 'boulder' });
                    expect(state.L.map((ladder) => ladder.n)).to.deep.equal(['Bouldering', 'Sport']);
                    expect(state.L[0].r).to.have.length(12);   // VB to V10
                    expect(state.L[0].r[4]).to.deep.equal(['V3', 'V3', 0, '#eda100', '#000']);   // in the medium band's colour
                });
                // help, under the setting, with the battery asked for as it connected
                cy.get('#watchHelpButton').should('not.exist');
                cy.get('[data-action="openSettings"]').click();
                cy.get('#watchHelp').scrollIntoView().should('be.visible').and('contain', 'Swipe up / down to open the menu.');
                cy.get('#watchBattery').should('have.text', 'Battery 1%');
                cy.get('#watchVersion').invoke('text').should('match', /^Climb Log [0-9a-z.]+$/);   // the app version, as the watch's menu shows it
                cy.window().its('asked').should('include', 'E.getBattery()');
                cy.get('#useWatch').uncheck({ force: true });
                cy.get('#watchHelp').should('not.be.visible');
                cy.get('#useWatch').check({ force: true });
                cy.get('#watchStatusText').should('have.text', 'Watch connected');
                cy.get('nav .icon-cog').click();

                // named as the phone names them
                cy.get('#system-font').check({ force: true });
                cy.window().should((win) => expect(lastState(win).L[0].r[5].slice(0, 3)).to.deep.equal(['f6A', 'f6A', 0]));
                // and the Boulderworld circuit's, when that is on, by the V grade it counts as
                cy.get('#boulderworld').check({ force: true });
                cy.window().should((win) => expect(lastState(win).L[0].r[5].slice(3)).to.deep.equal(['#ffd400', '#000']));
            });

            it('ticks, takes back and switches ladder from the watch, and finishes there', () => {
                cy.visit(boulderUrl, { onBeforeLoad: (win) => fakeBangle(win) });
                connect();
                cy.window().then((win) => { win.watchSays({ t: 'add', g: 'V3' }); win.watchSays({ t: 'add', g: 'V3' }); win.watchSays({ t: 'add', g: 'V5' }); });
                cy.get('#row-V3 .grade-count').should('have.text', '2');
                cy.get('#climbCount').should('have.text', '3');
                cy.window().should((win) => expect(lastState(win).L[0].r[6].slice(0, 3)).to.deep.equal(['V5', 'V5', 1]));
                cy.window().then((win) => win.watchSays({ t: 'undo', g: 'V5' }));
                cy.get('#climbCount').should('have.text', '2');

                cy.window().then((win) => win.watchSays({ t: 'tab', l: 'sport' }));
                cy.get('#tab-sport').should('be.checked');
                cy.window().then((win) => { win.watchSays({ t: 'add', g: '6a' }); win.watchSays({ t: 'harder', l: 'sport' }); });
                cy.get('#row-6a .grade-count').should('have.text', '1');
                cy.window().should((win) => {
                    let state = lastState(win);
                    expect(state.l).to.equal('sport');
                    expect(state.L[1].r.map((row) => row[0])).to.include('8a');   // one past 7c
                });

                cy.window().then((win) => win.watchSays({ t: 'finish' }));
                cy.get('body').should('have.attr', 'data-state', 'saving');
                cy.window().should((win) => expect(lastState(win).s).to.equal('saving'));
                cy.get('#summaryNext').click();
                cy.get('#saveSession').click();
                cy.window().should((win) => expect(lastState(win)).to.deep.equal({ t: 'state', m: 'ladder', s: 'idle' }));
                cy.window().then((win) => {
                    let saved = JSON.parse(win.localStorage.getItem('boulderLog'))[0];
                    expect(saved.climbs).to.deep.equal(['V3', 'V3']);
                    expect(saved.sport).to.deep.equal(['6a']);
                });
            });

            it('leaves Climb Log as it is when it is already on and open, and takes what waited there', () => {
                cy.request(appUrl + '/training/watch/mplog.app.js').then((response) => {
                    cy.visit(boulderUrl, { onBeforeLoad: (win) => fakeBangle(win,
                        (expression) => expression.includes('mplog.info') ? { hash: win.sourceHash(response.body), version: win.eval('watchVersion').replace(/^v/, '') } : 1,
                        () => [{ t: 'add', g: 'V4' }, { t: 'hello' }]) });
                });
                connect();
                cy.get('#row-V4 .grade-count').should('have.text', '1');
                cy.window().then((win) => {
                    expect(win.asked.some((expression) => expression.includes('Storage").write('))).to.equal(false);
                    expect(win.ran).not.to.include('load("mplog.app.js")');
                    expect(win.ran.some((line) => line.startsWith('mplog({"t":"hi"'))).to.equal(true);
                });
            });

            it('says when the watch drops out, and tries it again', () => {
                cy.visit(boulderUrl, { onBeforeLoad: (win) => fakeBangle(win) });
                connect();
                cy.window().then((win) => {
                    win.bangleDevice.gatt.connected = false;
                    win.bangleDevice.dispatchEvent(new win.Event('gattserverdisconnected'));
                });
                cy.get('.toast').should('contain', 'The watch disconnected');
                cy.get('#watchStatusText').should('have.text', 'Watch dropped out, trying again');
                cy.tick(10000);
                cy.get('#watchStatusText').should('have.text', 'Watch connected');

                // and not once disconnected on purpose
                cy.get('#watchSwitch').uncheck({ force: true });
                cy.get('#watchStatusText').should('have.text', 'Watch not connected');
                cy.get('#watchSwitch').should('not.be.checked');
                cy.get('#watchSwitch').check({ force: true });   // and back on from the switch
                cy.get('#watchStatusText').should('have.text', 'Watch connected');
            });

            it('charts the heart rate the watch reads against the climbs, and keeps it out of the log', () => {
                cy.visit(boulderUrl, { onBeforeLoad: (win) => fakeBangle(win) });
                connect();
                cy.window().should((win) => expect(lastState(win).h).to.equal(1));
                cy.get('#showHeartRate').should('not.be.visible');
                cy.tick(60000);
                cy.window().then((win) => win.watchSays({ t: 'hr', b: 92, a: 0 }));
                cy.get('#row-V3 .grade-add').click();
                cy.tick(60000);
                // the second read 30 seconds ago, while the phone was away
                cy.window().then((win) => { win.watchSays({ t: 'hr', b: 150, a: 0 }); win.watchSays({ t: 'hr', b: 120, a: 30 }); });
                cy.get('#showHeartRate').should('be.visible').and('have.text', 'Show heart rate');
                cy.get('#recentDetails').next().should('have.id', 'showHeartRate');   // to its right

                cy.window().then((win) => { win.gtag = cy.stub().as('gtag'); });
                cy.get('#showHeartRate').click();
                cy.get('@gtag').should('have.been.calledWith', 'event', 'heart_rate_viewed', { app: 'Gym Session' });
                cy.get('#heartRate').should('be.visible').and('contain', 'Take a screenshot, or share it (even with yourself).');
                cy.get('#heartChart polyline.beats').should('have.length', 1).invoke('attr', 'points').then((points) => {
                    let ys = points.split(' ').map((point) => Number(point.split(',')[1]));
                    expect(ys).to.have.length(3);
                    expect(ys[0]).to.be.greaterThan(ys[1]);   // in time order, 92 then 120
                    expect(ys[1]).to.be.greaterThan(ys[2]);
                });
                cy.get('#heartChart .climb-label').should('have.text', 'V3');
                cy.get('#heartChart .zone').should('not.exist');
                cy.get('#heartAge-40').check({ force: true });
                cy.get('#heartChart .zone-label').should((labels) => expect([...labels].map((label) => label.textContent))
                    .to.deep.equal(['Max 180', 'Hard 153', 'Moderate 126', 'Light 90']));
                cy.window().then((win) => expect(win.localStorage.getItem('heartRateAge')).to.equal('40'));

                // as a picture, to the share sheet
                cy.window().then((win) => {
                    Object.defineProperty(win.navigator, 'canShare', { configurable: true, value: () => true });
                    Object.defineProperty(win.navigator, 'share', { configurable: true, value: cy.stub().as('share').resolves() });
                });
                cy.get('#shareHeartRate').click();
                cy.get('@share').should((share) => {
                    expect(share).to.have.been.calledOnce;
                    let file = share.firstCall.args[0].files[0];
                    expect(file.type).to.equal('image/png');
                    expect(file.name).to.match(/^heart-rate-\d{4}-\d{2}-\d{2}\.png$/);
                    expect(file.size).to.be.greaterThan(1000);
                });
                cy.get('@gtag').should('have.been.calledWith', 'event', 'heart_rate_shared', { app: 'Gym Session' });
                cy.get('[data-action="hideHeartRate"]').click();

                finish();
                cy.get('#showHeartRate').should('be.visible');   // at the end too
                cy.get('#summaryHeart figcaption').should('have.text', 'Heart rate');   // and in the summary
                cy.get('#summaryHeart polyline.beats').should('have.length', 1);
                cy.get('#summaryHeart .climb-label').should('have.text', 'V3');
                cy.window().should((win) => expect(lastState(win)).to.include({ s: 'saving', h: 1 }));
                cy.get('#saveSession').click();
                cy.window().then((win) => {
                    expect(win.localStorage.getItem('boulderCurrentHeart')).to.equal(null);
                    expect(Object.keys(JSON.parse(win.localStorage.getItem('boulderLog'))[0])).not.to.include('beats');
                });
            });

            it('acts on what the watch sends once each and in order, asking again past a gap', () => {
                cy.visit(boulderUrl, { onBeforeLoad: (win) => fakeBangle(win) });
                connect();
                cy.window().then((win) => win.watchSays({ t: 'add', g: 'V4', q: 0 }));
                cy.get('#row-V4 .grade-count').should('have.text', '1');
                cy.window().should((win) => expect(lastState(win).ev).to.equal(1));   // so the watch can let it go
                // the second lost to a sleeping page: the third waits for it
                cy.window().then((win) => win.watchSays({ t: 'add', g: 'V4', q: 2 }));
                cy.window().should((win) => {
                    let hi = win.ran.filter((line) => line.startsWith('mplog({"t":"hi"')).pop();
                    expect(JSON.parse(hi.slice('mplog('.length, -1))).to.include({ id: win.eval('session.id'), ev: 1 });
                });
                cy.get('#row-V4 .grade-count').should('have.text', '1');
                cy.window().then((win) => ['1', '2', '0'].forEach((q) => win.watchSays({ t: 'add', g: 'V4', q: Number(q) })));
                cy.get('#row-V4 .grade-count').should('have.text', '3');
                // kept by session, through a reload
                cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('watchNext'))).to.deep.equal({ id: win.eval('session.id'), next: 3 }));
            });

            it('asks the watch again for the readings it missed as the page wakes, and keeps each once', () => {
                cy.visit(boulderUrl, { onBeforeLoad: (win) => fakeBangle(win) });
                connect();
                cy.tick(60000);
                cy.window().then((win) => { win.watchSays({ t: 'hr', b: 90, a: 0, n: 0 }); win.watchSays({ t: 'alt', m: 100, a: 0, n: 0 }); });
                cy.tick(5000);
                cy.window().then((win) => win.watchSays({ t: 'hr', b: 95, a: 0, n: 1 }));
                cy.tick(10000);   // the one in between lost, as to a sleeping page
                cy.window().then((win) => win.watchSays({ t: 'hr', b: 105, a: 0, n: 3 }));
                cy.document().trigger('visibilitychange');
                cy.window().should((win) => {
                    let hi = win.ran.filter((line) => line.startsWith('mplog({"t":"hi"')).pop();
                    expect(JSON.parse(hi.slice('mplog('.length, -1))).to.deep.equal({ t: 'hi', id: win.eval('session.id'), hr: 2, alt: 1, ev: 0 });
                });
                // sent again, and one it already had
                cy.window().then((win) => { win.watchSays({ t: 'hr', b: 100, a: 5, n: 2 }); win.watchSays({ t: 'hr', b: 95, a: 10, n: 1 }); });
                cy.window().should((win) => expect(win.eval('heart.beats.map((beat) => beat[2])')).to.deep.equal([0, 1, 2, 3]));
                cy.tick(300);
                cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('boulderCurrentHeart')).beats).to.have.length(4));
            });

            it('reads the heart rate from a heart rate monitor in place of the watch, one or the other', () => {
                cy.visit(boulderUrl, { onBeforeLoad: (win) => { fakeBangle(win); fakeHrm(win); } });
                connect();
                cy.get('#watchSupported').should('have.text', 'Supported watches: Bangle.js 2, Heart Rate Monitor (beta)');
                cy.get('#watchDevice-bangle').should('be.checked');

                cy.get('#watchDevice-hrm').check({ force: true });
                cy.get('#watchStatusText').should('have.text', 'Heart rate monitor connected');
                cy.window().should((win) => expect(win.bangleDevice.gatt.connected).to.equal(false));
                cy.get('#watchHelp').should('not.be.visible');   // the Bangle's

                // one reading every 5 seconds, as the Bangle sends them; a 16-bit one read as such
                cy.window().then((win) => { win.hrmSays(120); win.hrmSays(130); });
                cy.get('#showHeartRate').should('be.visible');
                cy.tick(5000);
                cy.window().then((win) => win.hrmSays(150, true));
                cy.window().should((win) => expect(JSON.parse(win.localStorage.getItem('boulderCurrentHeart')).beats.map((beat) => beat[1])).to.deep.equal([120, 150]));

                // dropped out, and tried again
                cy.window().then((win) => {
                    win.hrmDevice.gatt.connected = false;
                    win.hrmDevice.dispatchEvent(new win.Event('gattserverdisconnected'));
                });
                cy.get('.toast').should('contain', 'The watch disconnected');
                cy.tick(10000);
                cy.get('#watchStatusText').should('have.text', 'Heart rate monitor connected');

                // back to the Bangle, which the monitor makes way for
                cy.get('#watchDevice-bangle').check({ force: true });
                cy.get('#watchStatusText').should('have.text', 'Watch connected');
                cy.window().should((win) => expect(win.hrmDevice.gatt.connected).to.equal(false));
                cy.window().then((win) => expect(win.localStorage.getItem('trainingWatchDevice')).to.equal('bangle'));
            });

        });
    });

    describe('Endurance', function () {
        const enduranceUrl = appUrl + '/training/endurance/';

        // tap every climb on screen
        function tickAll(count) {
            tap(...Array.from({ length: count }, (_, i) => "#climb" + i));
        }

        it('saves the grade of every climb for the overview charts', () => {
            cy.visit(enduranceUrl);
            cy.get('#primaryButton').click();
            tickAll(4);                          // the warm up
            for (let set = 0; set < 3; set++) {
                cy.get('#skipRest').click();
                tickAll(4);                      // an endurance set is four laps
            }
            finish();
            cy.get('#saveSession').click();
            cy.window().then((win) => {
                const saved = JSON.parse(win.localStorage.getItem('enduranceLog'))[0];
                expect(saved.climbs).to.equal(16);
                expect(saved.grades).to.have.length(16);
                saved.grades.forEach((grade) => expect(grade).to.match(/^[4-7][abc]?\+?$/));
            });
        });

        it('finishes at any point, counting what was ticked', () => {
            cy.visit(enduranceUrl);
            cy.get('#primaryButton').click();
            tickAll(4);                          // the warm up
            cy.get('#skipRest').click();
            tickAll(2);                          // half of set 1
            cy.get('#finishButton').should('be.visible').click();
            cy.get('#summaryNext').click();
            cy.get('#saveSession').click();
            cy.window().then((win) => {
                const saved = JSON.parse(win.localStorage.getItem('enduranceLog'))[0];
                expect(saved.climbs).to.equal(6);
                expect(saved.grades).to.have.length(6);
                expect(saved.sets).to.equal(1);
                expect(saved.finish).to.be.at.least(saved.start);
                expect(saved.minutes).to.equal(0);
            });
        });
    });

    describe('Trad climbing', function () {
        const tradUrl = appUrl + '/training/trad/';

        it('ticks the climbs from the watch, as the gym does', () => {
            cy.visit(tradUrl, { onBeforeLoad: fakeBangle });
            cy.get('#primaryButton').click();
            connectWatch();
            cy.window().should((win) => {
                let state = lastState(win);
                expect(state).to.include({ m: 'ladder', s: 'running', l: 'trad' });
                expect(state.L[0].n).to.equal('Trad');
                expect(state.L[0].r[5].slice(0, 3)).to.deep.equal(['HS', 'HS', 0]);
            });
            cy.window().then((win) => win.watchSays({ t: 'add', g: 'HS' }));
            cy.get('#row-HS .grade-count').should('have.text', '1');
            cy.get('#watchHelp').should('contain', 'Swipe left / right to change grades.');
        });

        it('counts the climbs and names the hardest', () => {
            cy.visit(tradUrl);
            cy.get('#primaryButton').click();
            cy.get('#row-HS .grade-add').click();
            cy.get('#row-E1 .grade-add').click();
            cy.get('#row-HS .grade-add').click();
            cy.get('#climbCount').should('have.text', '3');
            cy.get('#summary').should('have.text', 'Hardest: E1');
            cy.get('#row-HS .grade-count').should('have.text', '2');
            cy.get('#row-HS .grade-minus').click();
            cy.get('#climbCount').should('have.text', '2');
        });

        it('merges with UKC unless switched off, saves it switched off, and reopens with it', () => {
            cy.visit(tradUrl);
            cy.get('#primaryButton').click();
            cy.get('#row-E1 .grade-add').click();
            cy.get('#alsoOnUkc').should('be.checked');   // on by default
            cy.get('#alsoOnUkc').click();
            finish();
            cy.get('#saveSession').click();
            // with no UKC logbook there is nothing to merge with yet
            cy.get('#log').should('contain', '1 trad climb').and('contain', 'hardest E1');
            cy.window().then((win) => {
                let saved = JSON.parse(win.localStorage.getItem('tradLog'))[0];
                expect(saved.climbs).to.deep.equal(['E1']);
                expect(saved.ukcOff).to.equal(true);
            });
            logEdit().click();
            cy.get('#alsoOnUkc').should('not.be.checked');
            // switched back on, nothing is saved for it
            cy.get('#alsoOnUkc').click();
            finish();
            cy.get('#saveSession').click();
            cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('tradLog'))[0]).not.to.have.property('ukcOff'));
        });

        it('saves how long the day out was, START to FINISH, and lists it', () => {
            cy.visit(tradUrl);
            cy.get('#primaryButton').click();
            cy.get('#row-VS .grade-add').click();
            cy.tick(3 * 3600000 + 25 * 60000);   // three hours twenty-five at the crag
            finish();
            cy.get('#saveSession').click();
            cy.window().then((win) => {
                const saved = JSON.parse(win.localStorage.getItem('tradLog'))[0];
                expect(saved.minutes).to.equal(205);
                expect(saved.finish - saved.start).to.equal(205 * 60000);
            });
            cy.get('#log').should('contain', 'hardest VS · 3h 25m');
        });

        it('lists every UKC day, less the trad climbs of one merged into a session here', () => {
            cy.visit(tradUrl, {
                onBeforeLoad(win) {
                    win.localStorage.setItem('ukcLogbook', JSON.stringify({ imported: '2026-09-13', leftOut: 0, climbs: [
                        { date: '2026-08-31', grade: 'HS', type: 'trad', name: 'Goin Back', crag: 'Moorhill Quarry', notes: 'Pumpy' },
                        { date: '2026-08-31', grade: 'V3', type: 'boulder', name: 'The Prow', crag: 'Moorhill Quarry', notes: '' },
                        { date: '2026-08-06', grade: 'E1', type: 'trad', name: 'No Alibi', crag: 'Moorhill Quarry', notes: '' },
                        { date: '2026-01-26', grade: '4+', type: 'sport', name: 'Scorpion', crag: 'Echo Valley', notes: '' }
                    ] }));
                    win.localStorage.setItem('tradLog', JSON.stringify(
                        [{ id: 1, date: '2026-08-06', climbs: ['E1'], rating: 0 }]));
                }
            });
            cy.get('.icon-info').click();
            cy.get('#ukcSummary').should('have.text', 'Imported 13 Sep 2026 · 2 days, 3 climbs, in the activity log below.');
            // in the activity log with the app's own session, sport and bouldering
            // days too - but not UKC's trad climbs of the day merged here, all it had
            cy.get('#log .log-entry').should('have.length', 3);
            cy.get('#log .log-entry').eq(2).should('contain', '26 Jan').and('contain', '1 sport climb');
            // a route beats a boulder for the day's hardest
            cy.get('#log .log-entry').first()
                .should('contain', '31 Aug').and('contain', '1 trad climb, 1 boulder')
                .and('contain', 'hardest Goin Back (HS) · Moorhill Quarry · from UKC');
            // read only: edited in UKC, so no wrench and no bin - and no stars,
            // since UKC exports no rating
            cy.get('#log .log-entry').first().find('[data-log], .rating-face').should('not.exist');
            logNote().should('be.visible').and('contain', 'Goin Back: Pumpy');
            // the app's own session keeps both
            cy.get('#log .log-entry').eq(1).should('contain', '6 Aug').and('not.contain', 'merged with UKC')
                .find('[data-log="edit"]').should('exist');
        });

        it('imports a UKC logbook from its info panel', () => {
            cy.visit(tradUrl);
            cy.get('#ukcFile').selectFile({ contents: Cypress.Buffer.from([
                'Name,Grade,Style,Partner(empty),Notes,Date,Crag,County,Region,Country,Pitches,Type',
                '"Goin Back","HS 4b","Lead O/S",,,31/Aug/26,"Moorhill Quarry","Co. Down","Northern Ireland","Northern Ireland",1,Trad'
            ].join('\r\n')), fileName: 'dankni_Logbook_DLOG.csv' }, { force: true });
            cy.window().its('localStorage').invoke('getItem', 'ukcLogbook').should('contain', 'Goin Back');
            // and on to the progress page, to see it charted
            cy.location('pathname').should('equal', '/training/progress/');
            cy.get('#tradFigure').should('be.visible');
        });
    });

    describe('Dans Loft', function () {
        const overviewUrl = appUrl + '/training/';
        const loftUrl = appUrl + '/training/dansloft/';

        it('stays off the apps list until its name is typed under the cog, then stays on it', () => {
            cy.visit(overviewUrl);
            cy.get('a[href="/training/dansloft/"]').should('not.exist');
            cy.get('nav .icon-cog').click();
            cy.get('#hiddenApp').should('have.attr', 'placeholder', 'Add a hidden App');
            cy.get('#hiddenApp').type('nope').blur();
            cy.tick(100);
            cy.get('.toast').should('contain', 'No hidden app by that name');
            cy.get('#hiddenApp').should('have.value', '').type('Dans Loft');
            cy.tick(100);
            cy.get('.toast').should('contain', 'Dans Loft added to your apps');
            cy.get('#hiddenApp').should('have.value', '');
            cy.get('.apps li#app-dansloft').next().should('have.id', 'ringsCard');
            cy.reload();
            cy.get('.apps li#app-dansloft a').should('have.attr', 'href', '/training/dansloft/').and('contain', 'Dans Loft');
        });

        it('counts each route as often as it is climbed, and takes one back', () => {
            cy.visit(loftUrl);
            cy.get('meta[name="robots"]').should('have.attr', 'content', 'noindex, nofollow');
            cy.get('#primaryButton').click();
            cy.get('#loftRoutes .loft-row').should('have.length', 16);
            tap('#row-6 .grade-add', '#row-6 .grade-add', '#row-1 .grade-add');
            cy.get('#row-6 .grade-count').should('have.text', '2');
            cy.get('#climbCount').should('have.text', '3');
            cy.get('#summary').should('have.text', 'Hardest: V3+ · 2 of 16 routes');
            cy.get('#row-6 .grade-minus').click();
            cy.get('#row-6 .grade-count').should('have.text', '1');
            cy.get('#climbCount').should('have.text', '2');
        });

        it('ticks its routes from the watch, as the gym does', () => {
            cy.visit(loftUrl, { onBeforeLoad: fakeBangle });
            cy.get('#primaryButton').click();
            connectWatch();
            cy.window().should((win) => {
                let state = lastState(win);
                expect(state).to.include({ m: 'ladder', s: 'running', l: 'loft', h: 1 });
                expect(state.L[0].n).to.equal('Loft');
                expect(state.L[0].r).to.have.length(16);
                expect(state.L[0].r[0]).to.deep.equal([1, 'V0', 0, '#ffd400', '#000']);
                expect(state.L[0].r[1].slice(3)).to.deep.equal(['#2ecc40', '#000']);   // green and white, by its first colour
            });
            cy.window().then((win) => { win.watchSays({ t: 'add', g: 6 }); win.watchSays({ t: 'add', g: 6 }); win.watchSays({ t: 'add', g: 1 }); });
            cy.get('#row-6 .grade-count').should('have.text', '2');
            cy.window().then((win) => win.watchSays({ t: 'undo', g: 6 }));
            cy.get('#climbCount').should('have.text', '2');
            cy.window().should((win) => expect(lastState(win).L[0].r.find((row) => row[0] === 6).slice(0, 3)).to.deep.equal([6, 'V3+', 1]));
            cy.get('#watchHelp').should('contain', 'Swipe left / right to change grades.');
            cy.window().then((win) => win.watchSays({ t: 'finish' }));
            cy.get('body').should('have.attr', 'data-state', 'saving');
        });

        // A route as it would be before it was placed, for the tests that place one
        const unplaced = (id) => (win) => win.localStorage.setItem('dansLoftDraft',
            JSON.stringify({ [id]: { start: null, end: null, path: [], notes: '' } }));

        it('shows a route on the floor plan from its i, with the way it goes', () => {
            cy.visit(loftUrl);
            cy.get('#primaryButton').click();
            cy.get('#row-6 .route-info').click();
            cy.get('#routeInfo').should('be.visible');
            cy.get('#routeInfoTitle').should('have.text', 'French Flags V3+');
            cy.get('#plan .plan-wall').should('exist');
            cy.get('#planMarks .plan-mark').should('have.length', 2);
            cy.get('#planKey').should('have.text', 'S start · E end');
            // start, every point of its path, and end
            cy.window().then((win) => {
                let route = win.getLoftRoute(6);
                cy.get('#planFlow').invoke('attr', 'points').should('equal',
                    [route.start, ...route.path, route.end].map((point) => point.join(',')).join(' '));
            });
            cy.get('#planEditor').should('not.be.visible');
            cy.get('body').type('{esc}');
            cy.get('#routeInfo').should('not.be.visible');
        });

        it('counts its climbs on the Progress boulder chart', () => {
            cy.visit(appUrl + '/training/progress/', {
                onBeforeLoad(win) {
                    win.localStorage.setItem('dansLoftLog', JSON.stringify([{ id: 1, date: '2026-09-12', climbs: [6, 6, 14], rating: 0 }]));
                }
            });
            cy.get('#boulderTotal').should('have.text', '3 boulders, 0 before');
        });
    });

    describe('Tracker', function () {
        const trackerUrl = appUrl + '/training/tracker/';
        const at = Date.UTC(2026, 11, 1, 18, 0) / 1000;
        const saved = (key, check) => cy.window().should((win) => check(JSON.parse(win.localStorage.getItem(key)), win));
        const answers = (win) => win.toClicker.filter((message) => message.t === 'got');
        const says = (...messages) => cy.window().then((win) => messages.forEach(win.clickerSays));

        function connected(messages, before = () => {}) {
            cy.visit(trackerUrl, { onBeforeLoad: (win) => {
                before(win);
                fakeClicker(win, () => [{ t: 'hello' }, ...messages]);
            } });
            connectClicker();
        }

        // what DOWNLOAD CSV gives, as text
        function csv() {
            return cy.window().then((win) => win.trackedFile().text());
        }

        it('is hidden until "track" is typed under the Apps page cog', () => {
            cy.visit(appUrl + '/training/');
            cy.get('.apps a[href="/training/tracker/"]').should('not.exist');
            cy.get('nav .icon-cog').click();
            cy.get('#hiddenApp').type('track');
            cy.get('.apps li').last().find('a').should('have.attr', 'href', '/training/tracker/').and('contain', 'Tracker').and('contain', 'Climb Tracker box').find('svg').should('exist');
            cy.request(trackerUrl).its('body').should('contain', 'noindex, nofollow');
        });

        it('is the only app with a clicker switch', () => {
            ['boulder', 'trad', 'tabata'].forEach((name) => {
                cy.visit(appUrl + '/training/' + name + '/');
                cy.get('body').should('have.attr', 'data-state', 'idle');
                cy.get('#useClicker, #clickerBar, #clickerSwitch').should('not.exist');
            });
        });

        it('follows a session under way, saving nothing, and drops it once discarded there', () => {
            const live = (v, marks) => ({ t: 'session', live: 1, v, a: 'boulder', c: '0000fa.' + at + '.30.00000.' + marks });
            connected([live(1, ''), { t: 'doing', a: 'boulder' }]);
            cy.get('body').should('have.attr', 'data-state', 'live');
            cy.get('#trackedName').should('have.text', 'Gym');
            says(live(2, 'tV3-bV4-fV5-t6a'));
            cy.get('#trackedCharts figure').should('have.length', 2);
            cy.get('#trackedCharts').should('contain', '2 boulders').and('contain', '1 climb');
            cy.get('#saveTracked').should('not.be.visible');
            cy.get('#trackedExport').should('not.be.visible');
            cy.window().should((win) => {
                expect(win.localStorage.getItem('boulderLog')).to.equal(null);
                expect(win.localStorage.getItem('boulderCurrent')).to.equal(null);
                expect(answers(win).pop()).to.deep.equal({ t: 'got', id: '0000fa', ok: 1, v: 2 });
            });
            says({ t: 'doing', a: '' });
            cy.get('body').should('have.attr', 'data-state', 'idle');
        });

        it('logs a dog from the clicker as one', () => {
            connected([{ t: 'session', a: 'trad', c: '0000fd.' + at + '.90.00000.dHVS-f6b-d6b-t6b-tVS' }, { t: 'doing', a: '' }]);
            cy.get('#trackedCharts .bar.dog').should('have.length', 2);
            cy.get('#saveTracked').click();
            saved('tradLog', (log, win) => {
                expect(log[0]).to.deep.include({ climbs: ['HVS', 'VS'], sport: ['6b', '6b'], falls: { '6b': 1 }, ascents: { HVS: ['dog'], VS: ['tick'], '6b': ['fall', 'dog', 'tick'] } });
            });
        });

        it('takes 999 climbs, the most the clicker keeps in a session', () => {
            const marks = Array.from({ length: 999 }, (_, i) => ['tV3', 'bV4', 'fV5', 't6a+'][i % 4]).join('-');
            connected([{ t: 'session', a: 'boulder', c: '0000fc.' + at + '.300.00000.' + marks }, { t: 'doing', a: '' }]);
            cy.get('#saveTracked').click();
            saved('boulderLog', (log) => {
                expect(log[0].climbs).to.have.length(500);
                expect(log[0].sport).to.have.length(249);
                expect(log[0].falls).to.deep.equal({ V5: 250 });
            });
        });

        it('puts a session too long for the tag together from its parts, a tap each, in any order', () => {
            const part = (k, marks, id = 'abc777') => cy.window().then((win) => { win.location.hash = '#boulder=' + id + '.' + at + '.90.00000.p' + k + '-3-5.' + marks; });
            cy.visit(trackerUrl + '#boulder=abc776.' + at + '.60.00000.tV1');
            cy.get('body').should('have.attr', 'data-state', 'finished');
            part(1, 'tV3-fV4');
            cy.get('body').should('have.attr', 'data-state', 'parts');
            cy.get('#trackedParts').should('have.text', '1 of 3 parts · 2 next');
            cy.get('#saveTracked').should('not.be.visible');
            part(3, 'bV5');
            part(3, 'bV5');
            cy.get('#trackedParts').should('have.text', '2 of 3 parts · 2 next');
            // a tap can open a tab of its own
            cy.visit(appUrl + '/training/');
            cy.visit(trackerUrl + '#boulder=abc777.' + at + '.90.00000.p2-3-5.tV4-t6a+');
            cy.get('body').should('have.attr', 'data-state', 'finished');
            cy.get('#saveTracked').click();
            saved('boulderLog', (log, win) => {
                expect(log[0]).to.deep.include({ climbs: ['V3', 'V4', 'V5'], sport: ['6a+'], falls: { V4: 1 }, minutes: 90, ascents: { V3: ['tick'], V4: ['fall', 'tick'], V5: ['flash'], '6a+': ['tick'] } });
                expect(win.localStorage.getItem('trackerParts')).to.equal(null);
            });
            // one of them again
            part(1, 'tV3-fV4');
            cy.location('hash').should('equal', '');
            cy.get('body').should('have.attr', 'data-state', 'finished').and('have.attr', 'data-logged');
            // another begun, then dropped
            part(2, 'tV2', 'abc778');
            cy.get('#trackedParts').should('have.text', '1 of 3 parts · 1 next');
            cy.get('#discardTracked').click();
            cy.get('#discardTracked').should('contain', 'SURE?').click();
            cy.get('body').should('have.attr', 'data-state', 'finished');
        });

        it('lists the sessions kept on the clicker, imports one with a note, and removes one once confirmed', () => {
            const kept = [{ a: 'tabata', c: '00000c.' + (at + 7200) + '.40.00000.w60-r30-n12-l1050', n: 0, f: 0 },
                { a: 'boulder', c: '00000b.' + at + '.90.00000.', n: 2, f: 1 }, { a: 'trad', c: '00000a.' + (at - 86400) + '.60.00000.', n: 1, f: 0 }];
            const live = { t: 'session', live: 1, v: 3, a: 'boulder', c: '00000d.' + (at + 9000) + '.5.00000.tV1' };
            connected([live, { t: 'doing', a: 'boulder' }, { t: 'list', s: kept, used: 5120, room: 119808, max: 50 }], (win) => {
                win.localStorage.setItem('tradLog', JSON.stringify([{ id: 5, date: '2026-11-30', clicker: '00000a', climbs: ['VS'], start: (at - 86400) * 1000, finish: (at - 82800) * 1000, title: 'Stanage' }]));
            });
            const row = (n) => cy.get('#clickerList .log-entry').eq(n);
            cy.get('#clickerList .log-entry').should('have.length', 3);
            cy.get('#clickerStorage').should('contain', '5 KB used').and('contain', '3 of 50 sessions').and('contain', '117 KB left')
                .find('[role="progressbar"]').should('have.attr', 'aria-valuenow', '4');
            row(0).should('contain', 'Tabata').and('contain', '12 reps').and('not.contain', 'Imported');
            row(1).should('contain', 'Gym').and('contain', '2 climbs').and('contain', '1 fall');
            row(2).should('contain', 'Stanage').and('contain', 'Imported').find('[data-action="importKept"]').should('not.exist');
            row(1).find('[data-action="importKept"]').should('be.visible').click();
            cy.window().should((win) => expect(win.toClicker.pop()).to.deep.equal({ t: 'get', id: '00000b' }));
            says({ t: 'session', past: 1, a: 'boulder', c: kept[1].c + 'tV3-fV4-bV4' });
            cy.get('body').should('have.attr', 'data-state', 'finished');
            cy.get('#sessionTitle').type('Slabs');
            // a climb ticked on the clicker meanwhile doesn't take its place
            says(Object.assign({}, live, { v: 4 }));
            cy.get('#sessionTitle').should('have.value', 'Slabs');
            cy.get('#saveTracked').click();
            saved('boulderLog', (log) => expect(log[0]).to.deep.include({ clicker: '00000b', climbs: ['V3', 'V4'], falls: { V4: 1 }, title: 'Slabs' }));
            row(1).should('contain', 'Slabs').and('contain', 'Imported');
            // the tabata, picked and dropped, then imported
            const pick = () => { row(0).find('[data-action="importKept"]').click(); says({ t: 'session', past: 1, a: 'tabata', c: kept[0].c }); };
            pick();
            cy.get('#saveTracked').should('have.text', 'SAVE TO TABATA');
            cy.get('#clearTracked').click();
            cy.tick(100);
            cy.get('.toast.danger .toast-confirm').click();
            cy.get('body').should('have.attr', 'data-state', 'live');
            cy.tick(1000);
            pick();
            cy.get('#saveTracked').click();
            saved('tabataLog', (log) => expect(log[0]).to.deep.include({ clicker: '00000c', work: 60, rest: 30, reps: 12, seconds: 1050 }));
            // removed only by REMOVE in the toast, and gone once the clicker says so
            row(2).find('.icon-trash').click();
            cy.tick(100);
            cy.get('.toast.danger .toast-reject').click();
            cy.window().should((win) => expect(win.toClicker.some((message) => message.t === 'remove')).to.equal(false));
            cy.tick(1000);
            row(2).find('.icon-trash').click();
            cy.tick(100);
            cy.get('.toast.danger .toast-confirm').should('have.text', 'REMOVE').click();
            cy.window().should((win) => expect(win.toClicker.pop()).to.deep.equal({ t: 'remove', id: '00000a' }));
            says({ t: 'list', s: kept.slice(0, 2) });
            cy.get('#clickerList .log-entry').should('have.length', 2);
            cy.get('#clickerStorage').should('not.be.visible');   // firmware before 1.6 doesn't say
            says({ t: 'list', s: [], used: 0, room: 124928, max: 50 });
            cy.get('#clickerStorage').should('be.visible').and('contain', '0 of 50 sessions');
            saved('tradLog', (log) => expect(log).to.have.length(1));
            cy.get('#clickerSwitch').uncheck({ force: true });
            cy.get('#clickerKept').should('not.be.visible');
        });

        it('clears the session on show, asking first if it is not in a log, and it stays cleared', () => {
            const done = { t: 'session', a: 'boulder', c: '0000fe.' + at + '.90.00000.tV3' };
            connected([done, { t: 'doing', a: '' }]);
            cy.get('#shareTracked, #downloadTracked').should('not.be.visible');
            cy.get('#clearTracked').click();
            cy.tick(100);
            cy.get('.toast.danger').should('contain', "hasn't been imported").find('.toast-reject').click();
            cy.get('body').should('have.attr', 'data-state', 'finished');
            cy.tick(1000);
            cy.get('#clearTracked').click();
            cy.tick(100);
            cy.get('.toast.danger .toast-confirm').should('have.text', 'CLEAR').click();
            cy.get('body').should('have.attr', 'data-state', 'idle');
            // sent again as it reconnects: not shown, nor said to be saved
            says(done);
            cy.get('body').should('have.attr', 'data-state', 'idle');
            cy.window().should((win) => expect(answers(win).pop()).to.deep.equal({ t: 'got', id: '0000fe', ok: 0 }));
            // added to on the clicker since, it is
            const more = Object.assign({}, done, { c: '0000fe.' + at + '.95.00000.tV3-tV4' });
            says(more);
            cy.get('body').should('have.attr', 'data-state', 'finished');
            cy.get('#saveTracked').click();
            cy.get('#downloadTracked').should('be.visible');
            cy.tick(1000);
            cy.get('#clearTracked').click();
            cy.get('.toast.danger').should('not.exist');
            cy.get('body').should('have.attr', 'data-state', 'idle');
            says(more);
            cy.window().should((win) => expect(answers(win).pop()).to.deep.equal({ t: 'got', id: '0000fe', ok: 1 }));
            cy.get('body').should('have.attr', 'data-state', 'idle');
            saved('boulderLog', (log) => expect(log).to.have.length(1));
        });

        it('can clear one left under way once disconnected, which shows again as it connects', () => {
            const live = { t: 'session', live: 1, v: 1, a: 'boulder', c: '0000fd.' + at + '.30.00000.tV3' };
            connected([live, { t: 'doing', a: 'boulder' }]);
            cy.get('body').should('have.attr', 'data-state', 'live');
            cy.get('#clearTracked').should('not.be.visible');
            cy.get('#clickerSwitch').uncheck({ force: true });
            cy.get('#shareTracked, #downloadTracked').should('not.be.visible');
            cy.get('#clearTracked').should('be.visible').click();
            cy.tick(100);
            cy.get('.toast.danger .toast-confirm').click();
            cy.get('body').should('have.attr', 'data-state', 'idle');
            cy.get('#trackedCharts').should('not.be.visible');
            connectClicker();
            cy.get('body').should('have.attr', 'data-state', 'live');
            // finished with nothing more on it
            says({ t: 'session', a: 'boulder', c: live.c });
            cy.get('body').should('have.attr', 'data-state', 'finished');
        });

        it('has an info box behind the i', () => {
            cy.visit(trackerUrl);
            cy.get('nav [data-action="openInfoBox"]').click();
            cy.get('#about').should('be.visible').and('contain', 'Climb Tracker Box');
            cy.get('#about a[href="/training/tracker/guide-v2/"]').should('be.visible');
            cy.request('/training/tracker/guide-v2/').its('body').should('contain', 'href="/training/tracker/"');
        });

        it('is given the code on a new clicker, once, and is known by its key after', () => {
            cy.visit(trackerUrl, { onBeforeLoad: (win) => fakeClicker(win, () => [{ t: 'pair' }], 'Clicker') });   // as 1.8 and before are called
            cy.get('#clickerCode').should('not.be.visible');
            cy.get('#clickerSwitch').check({ force: true });
            cy.get('#clickerStatusText').should('have.text', "Enter the clicker's code");
            cy.get('#clickerCode').should('be.visible').and('be.focused').type('12x3');
            cy.window().should((win) => expect(win.toClicker.map((message) => message.t)).to.deep.equal(['hi']));
            cy.get('#clickerCode').type('4').should('be.disabled');
            says({ t: 'pair', wrong: 1 });
            cy.get('#clickerCode').should('have.value', '').and('have.attr', 'aria-invalid', 'true');
            cy.get('#clickerCode').type('0567');
            cy.window().should((win) => {
                let [hi, first, second] = win.toClicker;
                expect(hi.key).to.match(/^[0-9a-f]{16}$/);
                expect(win.localStorage.getItem('clickerKey')).to.equal(hi.key);
                expect(first).to.include({ t: 'pair', code: '1234', key: hi.key });
                expect(second).to.include({ t: 'pair', code: '0567', key: hi.key, now: hi.now });
            });
            says({ t: 'hello' });
            cy.get('#clickerStatusText').should('have.text', 'Clicker connected');
            cy.get('#clickerCode').should('not.be.visible');
            // turned away on the clicker, it isn't tried again
            cy.get('#clickerSwitch').uncheck({ force: true });
            cy.get('#clickerSwitch').check({ force: true });
            cy.get('#clickerCode').should('be.visible');
            cy.window().then((win) => win.clickerDevice.gatt.disconnect());
            cy.get('#clickerStatusText').should('have.text', 'Clicker not connected');
            cy.get('#clickerSwitch').should('not.be.checked');
        });

        it('sends only the time and what has arrived unless asked', () => {
            connected([{ t: 'session', a: 'boulder', c: '0000fe.' + at + '.90.00000.tV3' }, { t: 'doing', a: '' }]);
            cy.get('#saveTracked').should('be.visible');
            cy.window().should((win) => expect([...new Set(win.toClicker.map((message) => message.t))].sort()).to.deep.equal(['got', 'hi']));
        });

        it('says when a tabata or the timer is running, then goes back to the session', () => {
            connected([{ t: 'session', a: 'boulder', c: '0000fe.' + at + '.90.00000.tV3' }, { t: 'doing', a: 'tabata' }]);
            cy.get('#trackedName').should('have.text', 'Running tabata');
            cy.get('#trackedCharts, #saveTracked').should('not.be.visible');
            says({ t: 'doing', a: 'timer' });
            cy.get('#trackedName').should('have.text', 'Running timer');
            says({ t: 'doing', a: '' });
            cy.get('#trackedName').should('have.text', 'Gym');
            cy.get('#saveTracked').should('be.visible');
        });

        it('saves a finished one to the gym only when asked, then exports it', () => {
            const code = '0000ff.' + at + '.90.00000.tV3-fV4-bV4-t6a-tNope';
            connected([{ t: 'session', a: 'boulder', c: code }]);
            cy.get('#saveTracked').should('have.text', 'SAVE TO GYM');
            cy.get('#shareTracked, #downloadTracked').should('not.be.visible');
            cy.window().should((win) => {
                expect(win.localStorage.getItem('boulderLog')).to.equal(null);
                expect(answers(win).pop()).to.deep.equal({ t: 'got', id: '0000ff', ok: 0 });
            });
            cy.get('#saveTracked').click();
            cy.location('pathname').should('equal', '/training/tracker/');
            saved('boulderLog', (log, win) => {
                expect(log).to.have.length(1);
                expect(log[0]).to.include({ id: at * 1000 + 255, date: '2026-12-01', start: at * 1000, finish: (at + 5400) * 1000, minutes: 90, clicker: '0000ff' });
                expect(log[0].climbs).to.deep.equal(['V3', 'V4']);
                expect(log[0].sport).to.deep.equal(['6a']);
                expect(log[0].falls).to.deep.equal({ V4: 1 });
                expect(log[0].ascents).to.deep.equal({ V3: ['tick'], V4: ['fall', 'flash'], '6a': ['tick'] });
                expect(answers(win).pop()).to.deep.equal({ t: 'got', id: '0000ff', ok: 1 });
            });
            cy.visit(trackerUrl);
            cy.get('#saveTracked').should('not.be.visible');
            cy.get('#downloadTracked').should('be.visible');
            csv().then((text) => {
                let rows = text.trim().split('\r\n').map((row) => row.split(','));
                expect(rows[0]).to.deep.equal(['App', 'Start', 'Finish', 'Type', 'Grade', 'Result']);
                expect(rows.slice(1).map((row) => row.slice(3))).to.deep.equal([['Bouldering', 'V3', 'tick'], ['Bouldering', 'V4', 'fall'], ['Bouldering', 'V4', 'flash'], ['Sport', '6a', 'tick']]);
                expect(rows[1][1]).to.match(/^2026-12-0\d \d\d:00$/);
            });
        });

        it('shares the CSV where the phone can, and downloads it', () => {
            cy.visit(trackerUrl + '#boulder=0000ff.' + at + '.90.00000.tV3', { onBeforeLoad: (win) => {
                win.localStorage.setItem('boulderLog', JSON.stringify([{ id: 1, date: '2026-12-01', climbs: ['V3'], sport: [], start: at * 1000, finish: (at + 5400) * 1000, clicker: '0000ff' }]));
                win.navigator.canShare = () => true;
                win.navigator.share = (what) => { win.shared = what; return Promise.resolve(); };
            } });
            cy.get('#shareTracked').click();
            cy.window().its('shared').should((what) => expect(what.files[0]).to.include({ name: 'tracker-boulder-2026-12-01.csv', type: 'text/csv' }));
            cy.window().then((win) => cy.stub(win, 'downloadFile').as('download'));
            cy.get('#downloadTracked').click();
            cy.get('@download').should('have.been.calledOnce');
            cy.window().then((win) => { win.navigator.canShare = undefined; win.drawTracked(); });
            cy.get('#shareTracked').should('not.be.visible');
            cy.get('#downloadTracked').should('be.visible');
        });

        it('leaves a session under way on the phone alone as it saves', () => {
            const current = JSON.stringify({ id: 9, date: '2026-12-01', climbs: ['E2'], sport: [], boulders: [], editing: false });
            cy.visit(trackerUrl + '#trad=0000fb.' + at + '.90.00000.tHS', { onBeforeLoad: (win) => win.localStorage.setItem('tradCurrent', current) });
            cy.get('#saveTracked').should('have.text', 'SAVE TO OUTSIDE').click();
            cy.get('#downloadTracked').should('be.visible');
            cy.location('pathname').should('equal', '/training/tracker/');
            saved('tradLog', (log, win) => {
                expect(log[0].climbs).to.deep.equal(['HS']);
                expect(win.localStorage.getItem('tradCurrent')).to.equal(current);
            });
        });

        it('counts back from now where the clicker had no time, and stays put when tapped again', () => {
            cy.visit(trackerUrl + '#trad=abc123.0.60.00030.tHVS-tE1');
            cy.location('hash').should('equal', '');
            cy.get('#sessionComment').should('have.value', '');
            cy.window().then((win) => {
                let first = win.readTracked(win.tracked);
                expect(win.Date.now() - first.finish).to.be.within(30 * 60000 - 5000, 30 * 60000 + 60000);
                win.location.hash = '#trad=abc123.0.60.00035.tHVS-tE1';
                cy.location('hash').should('equal', '').then(() => expect(win.readTracked(win.tracked).start).to.equal(first.start));
            });
            cy.get('#saveTracked').click();
            saved('tradLog', (log) => {
                expect(log[0].climbs).to.deep.equal(['HVS', 'E1']);
                expect(log[0].minutes).to.equal(60);
                expect(log[0]).not.to.have.property('ascents');
            });
        });

        it('takes sport and boulders outside, a mix of V and Font as V, and all Font as Font', () => {
            cy.visit(trackerUrl + '#trad=abc124.' + at + '.60.00000.tE1-t6a+-bV3-tf6A+-fV5');
            cy.get('#saveTracked').click();
            saved('tradLog', (log) => expect(log[0]).to.deep.include({ climbs: ['E1'], sport: ['6a+'], boulders: ['V3', 'V3'], falls: { V5: 1 } }));
            cy.visit(appUrl + '/training/progress/');
            cy.get('body').should('contain', '1 trad climb, 1 sport climb, 2 boulders');
            cy.clearLocalStorage();
            cy.visit(trackerUrl + '#trad=abc125.' + at + '.60.00000.tf6A+-tf7B');
            cy.get('#saveTracked').click();
            saved('tradLog', (log) => expect(log[0].boulders).to.deep.equal(['f6A+', 'f7B']));
        });

        it('saves a tabata, with its grade, and exports it', () => {
            cy.visit(trackerUrl + '#tabata=00abcd.' + at + '.40.00000.w60-r30-n12-l1050-g6a+');
            cy.get('#trackedCharts').should('have.text', '12 reps of 6a+ · 60s on, 30s off');
            cy.get('#saveTracked').should('have.text', 'SAVE TO TABATA').click();
            saved('tabataLog', (log) => {
                expect(log).to.have.length(1);
                expect(log[0]).to.include({ date: '2026-12-01', work: 60, rest: 30, reps: 12, seconds: 1050, grade: '6a+', kind: 'Climbing', clicker: '00abcd' });
            });
            cy.visit(trackerUrl);
            csv().should('contain', ',60,30,12,1050,6a+');
        });

        it('saves over its own once re-opened on the clicker, keeping the note', () => {
            cy.visit(trackerUrl + '#boulder=0000aa.' + at + '.40.00000.tV3');
            cy.get('#sessionTitle').type('Comp wall');
            cy.get('#sessionComment').should('have.attr', 'placeholder', 'Anything worth remembering?').type('Good');
            cy.get('#rate4').click();
            cy.reload();   // kept till it is saved
            cy.get('#sessionTitle').should('have.value', 'Comp wall');
            cy.get('#saveSession').should('not.be.visible');   // the panel's own
            cy.get('#saveTracked').click();
            cy.get('#endingDiv').should('not.be.visible');
            saved('boulderLog', (log) => expect(log[0]).to.include({ comment: 'Good', rating: 4, title: 'Comp wall' }));
            cy.window().then((win) => { win.location.hash = '#boulder=0000aa.' + at + '.55.00000.tV3-tV5'; });
            cy.get('#sessionComment').should('be.visible').and('have.value', 'Good');
            cy.get('#saveTracked').should('be.visible').click();
            saved('boulderLog', (log) => {
                expect(log).to.have.length(1);
                expect(log[0]).to.deep.include({ climbs: ['V3', 'V5'], minutes: 55, comment: 'Good', rating: 4, title: 'Comp wall' });
            });
        });

        it('takes the link off an older clicker, made for the app itself', () => {
            cy.visit(appUrl + '/training/boulder/#clicker=0000ff.' + at + '.90.00000.tV3');
            cy.location('pathname').should('equal', '/training/tracker/');
            cy.get('#saveTracked').should('have.text', 'SAVE TO GYM');
            saved('trackerSession', (kept) => expect(kept).to.include({ a: 'boulder', live: false }));
        });
    });

    (Cypress.env('entorns') ? describe : describe.skip)('Entorns', function () {
        const entornsUrl = appUrl + '/training/entorns/';

        function visitEntorns() {
            cy.visit(entornsUrl, { onBeforeLoad: (win) => { win.Math.random = () => 0; } });
        }
        function play(ms) {
            cy.tick(ms);
            cy.wait(50);
        }
        // the gauges held where a test puts them, rather than rising and falling with the screen
        function pull(left, right) {
            cy.window().then((win) => win.eval(`stepFakeKg = () => {}; fake.left = ${left}; fake.right = ${right};`));
        }
        const read = (expression) => cy.window().then((win) => win.eval(expression));
        function start() {
            visitEntorns();
            pull(0, 0);
            cy.get('#primaryButton').click();
        }

        it('can not be added to the apps list', () => {
            cy.visit(appUrl + '/training/');
            cy.get('nav .icon-cog').click();
            cy.get('#hiddenApp').type('Entorns').blur();
            cy.tick(50);
            cy.get('.toast').should('contain', 'No hidden app by that name');
            cy.get('a[href="/training/entorns/"]').should('not.exist');
        });

        it('walks the way of the gauge over 1 kg, or of the one 1 kg ahead, and stands still between', () => {
            start();
            pull(0, 2);
            play(1000);
            read('game.x').should('be.within', 2.9, 3.1);
            read('game.facing').should('equal', 1);
            pull(2, 2.5);
            play(1000);
            read('game.x').should('be.within', 2.9, 3.1);
            pull(0.9, 0.9);
            play(1000);
            read('game.x').should('be.within', 2.9, 3.1);
            pull(2.5, 1.2);
            play(500);
            read('game.x').should('be.within', 1.4, 1.6);
            read('game.facing').should('equal', -1);
            // no further back than a little behind the start
            play(5000);
            read('game.x').should('equal', -5);
        });

        it('jumps on a 3 kg pull on either gauge', () => {
            start();
            pull(0, 2.9);
            play(200);
            read('game.air').should('equal', 0);
            pull(0, 3);
            play(200);
            read('game.air').should('be.above', 0);
            play(1000);
            read('game.air').should('equal', 0);
            pull(0, 0);
            play(100);
            pull(3, 0);
            play(200);
            read('game.air').should('be.above', 0);
        });

        it('climbs a right wall on the right gauge alone, faster the higher up its band, and falls when it lets go', () => {
            start();
            pull(0, 2);
            play(6000);
            read('game.state').should('equal', 'climbing');
            read('ahead().kg').should('equal', 2);
            // the bottom of the band: 3 m a second, whatever the left gauge says
            pull(20, 2);
            read('game.y').then((from) => {
                play(1000);
                read('game.y').should('be.within', from + 2.9, from + 3.1);
            });
            // near its top, 20% faster
            pull(0, 6.5);
            read('game.y').then((from) => {
                play(400);
                read('game.y').should('be.within', from + 1.38, from + 1.46);
            });
            cy.get('#force-right .force-mark').should('be.visible');
            cy.get('#force-left .force-mark').should('not.be.visible');
            pull(0, 0);
            play(600);
            read('game.state').should('equal', 'falling');
            play(1500);
            read('game.state').should('equal', 'running');
            read('game.lives').should('equal', 1);
        });

        it('climbs a chimney only on both gauges, and tops out onto the floor above, running back the other way', () => {
            start();
            // to the foot of the first floor's chimney
            cy.window().then((win) => win.eval(`
                game.next = game.floors[0].walls.length;
                game.y = ahead().base;
                game.x = ahead().edge - 3;`));
            read('ahead().kind').should('equal', 'chimney');
            pull(0, 2);
            play(2000);
            read('game.state').should('equal', 'running');
            cy.get('#force-left .force-mark').should('be.visible');
            // both together stand still, and climb
            pull(2, 2);
            play(200);
            read('game.state').should('equal', 'chimney');
            play(3500);
            read('game.state').should('equal', 'running');
            read('floorNow().index').should('equal', 1);
            read('floorNow().dir').should('equal', -1);
            read('game.facing').should('equal', -1);
            read('game.y').then((y) => read('game.floors[1].base').should('equal', y));
            // the left gauge now walks it on along the floor, and its walls are left walls
            pull(2, 0);
            read('game.x').then((from) => {
                play(1000);
                read('game.x').should('be.within', from + 2.9, from + 3.1);
            });
            read('sideOf(floorNow())').should('equal', 'left');
        });

        it('turns every floor round the way the last one came, each above the one before', () => {
            visitEntorns();
            read('game.floors.map(floor => floor.dir)').should('deep.equal', [1, -1, 1]);
            read('game.floors.every((floor, n) => n === 0 || floor.underside > game.floors[n - 1].top)').should('equal', true);
            read('game.floors.every(floor => floor.walls.length >= 2 && floor.walls.length <= 4)').should('equal', true);
        });
    });

    describe('One app', function () {
        const pages = ['/training/', '/training/progress/', '/training/rings/', '/training/timer/',
            '/training/gilford/', '/training/boulder/', '/training/endurance/', '/training/loft/', '/training/trad/', '/training/nohangs/', '/training/tabata/', '/training/gaps/',
            '/training/dansloft/'];

        it('installs as a single app covering every page', () => {
            cy.request(appUrl + '/training/manifest.json').its('body').should((manifest) => {
                expect(manifest.scope).to.equal('/training/');
                expect(manifest.start_url).to.equal('/training/');
                expect(manifest.display).to.equal('standalone');
            });
        });

        it('offers a reload when a new version takes over, and waits to be tapped', () => {
            cy.visit(appUrl + '/training/timer/');
            cy.window().then((win) => win.navigator.serviceWorker.dispatchEvent(new win.Event('controllerchange')));
            cy.tick(100);   // the toast fades in on a timer, and the clock is frozen
            cy.get('.toast').should('be.visible').and('contain', "There's a new version - tap to reload");
            // it stays, where an ordinary toast is gone in a few seconds
            cy.tick(10000);
            cy.get('.toast').should('be.visible');
            // a tap reloads the page
            cy.window().then((win) => { win.beforeReload = true; });
            cy.get('.toast-action').click();
            cy.window().should('not.have.property', 'beforeReload');
        });

        pages.forEach((page) => {
            // The host serves /training/timer as well as /training/timer/, without a
            // redirect - every stylesheet and script has to load either way
            it('gives ' + page + ' the shared manifest and a full screen button, styled and running without its trailing slash', () => {
                cy.visit(appUrl + page.replace(/\/$/, ''));
                cy.get('link[rel="manifest"]').should('have.attr', 'href', '/training/manifest.json');
                cy.get('meta[name="apple-mobile-web-app-title"]').should('have.attr', 'content', 'Training');
                cy.get('#fullscreen').should('be.visible').and('have.class', 'icon-resize-full');
                cy.get('nav').should('have.css', 'background-color', 'rgb(18, 18, 18)');
                cy.get('.bottom-nav .bottom-nav-item').should('have.length', 5);
            });
        });

    });

    describe('Bottom navigation', function () {

        it('shows the app you are in, and links back to it from elsewhere', () => {
            cy.visit(appUrl + '/training/timer/');
            // where you are, not a link
            cy.get('.bottom-nav .bottom-nav-item').eq(3).should('have.class', 'current')
                .and('contain', 'Circuit').and('not.have.attr', 'href');
            cy.get('.bottom-nav a').first().should('have.attr', 'href', '/training/');
            cy.visit(appUrl + '/training/');
            cy.get('.bottom-nav .bottom-nav-item').eq(3).should('contain', 'Circuit')
                .and('have.attr', 'href', '/training/timer/');
            // and following it gets there
            cy.get('.bottom-nav .bottom-nav-item').eq(3).click();
            cy.location('pathname').should('equal', '/training/timer/');
        });
    });

    describe('Progress and sessions', function () {
        const overviewUrl = appUrl + '/training/';
        const progressUrl = appUrl + '/training/progress/';

        // The clock is frozen at 13 Sep 2026, so the last 7 days are 7-13 Sep and
        // the 7 before are 31 Aug - 6 Sep.
        const logs = {
            boulderLog: [
                { id: 1, date: '2026-09-13', climbs: ['V2', 'V5', 'V10'], rating: 3 },
                { id: 2, date: '2026-09-03', climbs: ['V3'], rating: 2 },
                { id: 3, date: '2026-07-01', climbs: ['V1'], rating: 1 }
            ],
            gilfordLog: [
                { id: 4, date: '2026-09-12', climbs: [1, 3, 12], rating: 4 }      // 4, 6b, 7a
            ],
            enduranceLog: [
                { id: 5, date: '2026-09-10', style: 'endurance', maxGrade: '7a', sets: 1, climbs: 3,
                  grades: ['6a', '6b', '8a'], rating: 3 },
                { id: 6, date: '2026-08-01', style: 'power', maxGrade: '7a', sets: 3, climbs: 10, rating: 3 }
            ]
        };

        function visitWith(seed) {
            cy.visit(progressUrl, {
                onBeforeLoad(win) {
                    Object.keys(seed).forEach((key) => win.localStorage.setItem(key, JSON.stringify(seed[key])));
                }
            });
        }

        function labels(chart) {
            return cy.get(chart + ' .label').then(($labels) => [...$labels].map((label) => label.textContent));
        }

        it('marks each day climbed on a calendar above the sessions', () => {
            visitWith(Object.assign({}, logs, {
                lapTimerLog: [{ id: 20, date: '2026-09-13', total: 60000, laps: 3, rating: 0 }]   // a second on the 13th
            }));
            cy.get('#sessionCalendar svg').should('be.visible');
            // each day in the colour of its hardest grade, as the charts band them:
            // V10 is very hard, the tick list's 7a hard, V3 medium and V1 easy
            cy.get('#sessionCalendar rect[data-date="2026-09-13"]').should('have.class', 'band-vhard')
                // the day's sessions as the log below names them, a line each
                .find('title').invoke('text').then((text) => {
                    const lines = text.split('\n');
                    expect(lines).to.have.length(3);
                    expect(lines[0]).to.equal('13 Sep 2026');
                    expect(text).to.contain('3 laps').and.contain('hardest V10');
                });
            cy.get('#sessionCalendar rect[data-date="2026-09-12"]').should('have.class', 'band-hard');
            cy.get('#sessionCalendar rect[data-date="2026-09-03"]').should('have.class', 'band-medium');
            cy.get('#sessionCalendar rect[data-date="2026-07-01"]').should('have.class', 'band-easy');
            // a session with no grade in it, and a day with none
            cy.get('#sessionCalendar rect[data-date="2026-08-01"]').should('have.class', 'plain');
            cy.get('#sessionCalendar rect[data-date="2026-09-11"]').should('have.class', 'none')
                .find('title').should('have.text', '11 Sep 2026: no sessions');
            // today is the last square - nothing drawn for the rest of the week
            cy.get('#sessionCalendar rect[data-date="2026-09-14"]').should('not.exist');
            // 13 and 12 Sep, 10 and 3 Sep, 1 Aug and 1 Jul
            cy.get('#sessionCalendar rect:not(.none)').should('have.length', 6);
            cy.get('.calendar-key').should('have.text', '11 May – 13 Sep 2026 · 6 days climbed');
        });

        it('adds up the time trained in the last 30 and 7 days from each app, in its own units', () => {
            visitWith({
                boulderLog: [
                    { id: 1, date: '2026-09-13', climbs: ['V2'], rating: 3, minutes: 45 },
                    { id: 2, date: '2026-08-01', climbs: ['V2'], rating: 3, minutes: 100 }   // over 30 days ago
                ],
                lapTimerLog: [{ id: 3, date: '2026-09-10', total: 30 * 60000, laps: 3, rating: 0 }],   // ms
                loftLog: [{ id: 4, date: '2026-09-02', seconds: 900, moves: 20, rating: 0 }],          // seconds
                rockRingsLog: [{ id: 5, date: '2026-09-03', difficulty: 'easy', seconds: 570, rating: 0 }],   // saved at 9:30
                noHangsLog: [{ id: 6, date: '2026-09-01', rating: 0 }],   // saved before it kept time: the whole 9:40
                tradLog: [{ id: 7, date: '2026-09-04', climbs: ['VS'], rating: 0 }]                    // from before it was timed
            });
            // 45 + 30 + 15 + 9.5 + 9 2/3 minutes; a boulder, 3 laps and a trad climb
            // the last 7 days, from the 7th: the boulder and the laps
            cy.get('#sessionsStats').invoke('prop', 'innerText')
                .should('equal', 'Last 30 days · 6 sessions · 1h 49m · 5 climbs');
        });

        it('shows the time trained in the range picked, a row for each app grouped by kind of training', () => {
            visitWith({
                boulderLog: [
                    { id: 1, date: '2026-09-10', climbs: ['V2'], rating: 3, minutes: 60 },
                    { id: 2, date: '2026-08-01', climbs: ['V2'], rating: 3, minutes: 500 }   // the 30 days before
                ],
                lapTimerLog: [{ id: 3, date: '2026-09-01', total: 30 * 60000, laps: 3, rating: 0 }],
                loftLog: [{ id: 4, date: '2026-08-20', seconds: 900, moves: 20, rating: 0 }],
                tradLog: [{ id: 5, date: '2026-09-04', climbs: ['VS'], rating: 0 }]   // no time kept
            });
            cy.get('label[for="range-30"]').click();
            cy.get('#timeFigure').should('be.visible');
            cy.get('#timeFold').should('not.have.attr', 'open');   // folded until tapped
            cy.get('#timeTotal').should('be.visible').and('have.text', '1h 45m, ▼ down 79%');   // in the title, folded
            cy.get('#timeTotal .change').should('have.class', 'down');
            cy.get('#timeBars .bar-row').should('have.length', 3);   // no fingerboard to show
            cy.get('#timeBars .bar-row').eq(0).should('have.class', 'train-climbing')
                .and('have.attr', 'title', 'Gym Session: 1h 00m, 8h 20m before');
            cy.get('#timeBars .bar-row').eq(0).find('.bar-value').should('have.text', '1h 00m 57%');
            cy.get('#timeBars .bar-row').eq(0).find('.before').should('have.length', 1);
            cy.get('#timeBars .bar-row').eq(1).should('have.class', 'train-climbing')
                .and('have.attr', 'title', 'Lap Timer: 30 min, 0 min before');
            cy.get('#timeBars .bar-row').eq(2).should('have.class', 'train-climbing').find('.bar-name').should('have.text', 'Twister');
            cy.get('#timeBars .bar-row').eq(2).find('.before').should('not.exist');
            cy.get('#timeBars button').should('not.exist');
            cy.get('#timeLegend .legend').should('have.text', 'The 30 days before');
            // all time has nothing to compare with
            cy.get('label[for="range-all"]').click();
            cy.get('#timeTotal').should('have.text', '10h 05m');
            cy.get('#timeLegend .legend').should('not.exist');
        });

        it('shows the climbs done in the range picked, folded to the total', () => {
            visitWith({
                boulderLog: [
                    { id: 1, date: '2026-09-10', climbs: ['V2', 'V3'], sport: ['6a'], rating: 3, minutes: 60 },
                    { id: 2, date: '2026-08-01', climbs: ['V2'], rating: 3, minutes: 500 }   // the 30 days before
                ],
                tradLog: [{ id: 3, date: '2026-09-04', climbs: ['VS'], rating: 0 }]
            });
            cy.get('label[for="range-30"]').click();
            cy.get('#kindFigure').should('be.visible');
            cy.get('#kindTotal').should('have.text', '4 climbs, ▲ up 300%');
            cy.get('#kindTotal .change').should('have.class', 'up');
            cy.get('#kindFold').should('not.have.attr', 'open');
            cy.get('#kindFold summary').should('contain', 'Climbs done').click();
            cy.get('#kindBars .bar-name').then((names) => expect([...names].map((name) => name.textContent)).to.deep.equal(['Bouldering', 'Sport', 'Trad']));
            cy.get('#kindBars .bar-row').should('have.class', 'train-climbing');
            cy.get('#kindBars .bar-row').eq(0).should('have.attr', 'title', 'Bouldering: 2, 1 before');
            cy.get('#kindBars .bar-row').eq(2).find('.bar-value').should('have.text', '1 25%');
            cy.get('#kindBars button').should('not.exist');
            cy.get('#kindLegend .legend').should('have.text', 'The 30 days before');
        });

        it('counts Tabata repeaters as fingerboard and a classic Tabata as other, in a fixed order', () => {
            const day = '2026-09-10';
            visitWith({
                noHangsLog: [{ id: 1, date: day, seconds: 600, rating: 0 }],
                rockRingsLog: [{ id: 2, date: day, difficulty: 'easy', seconds: 300, rating: 0 }],
                tabataLog: [
                    { id: 3, date: day, routine: 'Max hangs', work: 7, rest: 3, reps: 10, sets: 2, setRest: 240, seconds: 1200, rating: 0 },
                    { id: 4, date: day, work: 20, rest: 10, reps: 8, seconds: 600, rating: 0 }
                ],
                gapsLog: [{ id: 5, date: day, input: 'tindeq', time: 3600, score: 1 }]
            });
            // other is the bigger, but fingerboard still comes first
            cy.get('#timeBars .bar-row').then((rows) => expect([...rows].map((row) => row.querySelector('.bar-name').textContent + ' ' + row.classList[1]))
                .to.deep.equal(['Tabata train-climbing', 'No Hangs train-climbing', 'Rock Rings train-climbing', 'Tindeq Arcade train-climbing', 'Tabata train-climbing']));
        });

        it('counts a Tabata as whatever it was saved as', () => {
            const day = '2026-09-10';
            visitWith({
                tabataLog: [
                    { id: 1, date: day, routine: 'Max hangs', work: 7, rest: 3, reps: 10, sets: 2, setRest: 240, seconds: 1200, rating: 0, kind: 'Other' },
                    { id: 2, date: day, work: 20, rest: 10, reps: 8, seconds: 600, rating: 0, kind: 'Climbing' }
                ]
            });
            cy.get('#timeBars .bar-row').should('have.length', 2);
            cy.get('#timeBars .bar-row').eq(0).should('have.class', 'train-climbing').find('.bar-value').should('have.text', '10 min 33%');
            cy.get('#timeBars .bar-row').eq(1).should('have.class', 'train-climbing').find('.bar-value').should('have.text', '20 min 67%');
        });

        it('leaves out the time trained with no time kept', () => {
            visitWith({ tradLog: [{ id: 7, date: '2026-09-04', climbs: ['VS'], rating: 0 }] });
            cy.get('#sessions').should('be.visible');
            cy.get('#kindFigure').should('be.visible');
            cy.get('#timeFigure').should('not.be.visible');
        });

        it('saves how long a No Hangs session ran', () => {
            cy.visit(appUrl + '/training/nohangs/');
            // app is a const of the page's script, not a property of its window
            cy.window().then((win) => win.eval('app.clock.reset(); app.clock.start()'));
            cy.tick(42000);
            cy.window().then((win) => {
                win.saveSession();
                expect(JSON.parse(win.localStorage.getItem('noHangsLog'))[0].seconds).to.equal(42);
            });
        });

        it("reopens a session in its app from the Logs page's Edit", () => {
            visitWith({ boulderLog: [{ id: 7, date: '2026-09-13', climbs: ['V2', 'V4'], rating: 4, comment: 'Slab day' }] });
            cy.get('#allLogs summary').first().click();
            cy.get('#allLogs a.icon-wrench').click();
            cy.location('pathname').should('eq', '/training/boulder/');
            cy.location('hash').should('eq', '');
            cy.tick(10);   // reopened once the page is drawn
            cy.get('#saveSession').should('have.text', 'UPDATE SESSION');
            cy.get('#sessionComment').should('have.value', 'Slab day');
        });

        it('deletes a session from the Logs page once confirmed, from its own app only', () => {
            visitWith({ boulderLog: [{ id: 7, date: '2026-09-13', climbs: ['V2'] }, { id: 8, date: '2026-09-12', climbs: ['V3'] }],
                        enduranceLog: [{ id: 7, date: '2026-09-11', climbs: 5 }] });
            cy.get('#allLogs .log-entry').should('have.length', 3).first().find('summary').click();
            cy.get('#allLogs .log-entry').first().find('.icon-trash').click();
            cy.tick(100);
            cy.get('.toast.danger').should('contain', '13 Sep 2026').find('.toast-reject').click();
            cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('boulderLog'))).to.have.length(2));
            cy.tick(1000);
            cy.get('#allLogs .log-entry').first().find('.icon-trash').click();
            cy.tick(100);
            cy.get('.toast.danger .toast-confirm').should('have.text', 'DELETE').click();
            cy.get('#allLogs .log-entry').should('have.length', 2).first().should('contain', '12 Sep');
            cy.window().then((win) => {
                expect(JSON.parse(win.localStorage.getItem('boulderLog')).map((entry) => entry.id)).to.deep.equal([8]);
                expect(JSON.parse(win.localStorage.getItem('enduranceLog')).map((entry) => entry.id)).to.deep.equal([7]);
                expect(JSON.parse(win.localStorage.getItem('syncDeleted'))[0]).to.include({ key: 'boulderLog', id: 7 });
            });
        });

        it('lists a Tindeq Arcade run on a Progressor with its score, its app icon and no stars, and none on the screen', () => {
            visitWith({ gapsLog: [
                { id: 1, date: '2026-09-12', score: 3000, seconds: 9, walls: 2, coins: 3, input: 'tap', maxPull: 20 },
                { id: 2, date: '2026-09-13', score: 14900, seconds: 15, walls: 3, coins: 4, input: 'tindeq', maxPull: 20, peakKg: 14.5 }
            ] });
            cy.get('#activity .log-entry').should('have.length', 1)
                .and('contain', '14,900').find('.log-icon .log-app-icon').should('exist');
            cy.get('#activity .tindeq-mark').should('not.exist');
            cy.get('#activity .rating-face').should('not.exist');
        });

        it('draws both grade charts over the last year by default', () => {
            visitWith(logs);
            cy.get('#performance').should('be.visible');
            cy.get('#progressEmpty').should('not.be.visible');
            cy.get('#range-365').should('be.checked');
            cy.get('#performance svg:not(.fold-chevron)').should('have.length', 2);
            // nothing in the year before, so no line on any bar
            cy.get('#performance line.before').should('not.exist');
            // the grade colours need no key - the grade is under every column - so
            // the only thing in the key is the line for the year before
            cy.get('#boulderChart .legend').should('have.text', 'The year before');
            cy.get('#sportChart .legend .legend-item').should('have.length', 1);
        });

        it('shows everything over all time', () => {
            visitWith(logs);
            cy.get('label[for="range-all"]').click();
            cy.get('#boulderTotal').should('have.text', '5 boulders');
            cy.get('#boulderChart .legend').should('not.exist');
        });

        it('adds the sport climbs from a gym session', () => {
            visitWith({ boulderLog: [{ id: 1, date: '2026-09-13', climbs: ['V2'], sport: ['6b', '7a', '4+'], rating: 0 }] });
            cy.get('#sportTotal').should('have.text', '3 climbs, 0 before');
            labels('#sportChart').should('include.members', ['4+', '6b', '7a']);
            cy.get('#allLogs .log-entry').first().should('contain', 'Gym Session')
                .and('contain', '1 boulder, 3 sport climbs').and('contain', 'hardest V2 · 7a');
        });

        it('charts split out low grades on the rungs they fall on', () => {
            visitWith({ boulderLog: [{ id: 1, date: '2026-09-13', climbs: [], sport: ['4a', '4c', '5b', '5c'], rating: 0 }] });
            cy.get('#sportTotal').should('have.text', '4 climbs, 0 before');
            labels('#sportChart').should('include.members', ['4', '4+', '5', '5+']);
            cy.get('#allLogs .log-entry').first().should('contain', '4 sport climbs').and('contain', 'hardest 5c');
            cy.get('.log-heading').should('have.text', 'Activity Log');
        });

        it('compares the last 7 days with the 7 before', () => {
            visitWith(logs);
            cy.get('label[for="range-7"]').click();
            cy.get('#boulderTotal').should('have.text', '3 boulders, ▲ up 200%');
            // the 7 days before is a line on each bar, not a bar of its own
            cy.get('#boulderChart .bar').should('have.length', 3);
            cy.get('#boulderChart line.before').should('have.length', 1);
            cy.get('#boulderChart .legend').should('have.text', 'The 7 days before');
            cy.get('#boulderChart title').first().should('contain', 'V0');
        });

        describe('Trad', function () {
            // Three UKC climbs over two days, and a trad app session on the first
            const logbook = { imported: '2026-09-13', leftOut: 0, climbs: [
                { date: '2026-08-31', grade: 'HS', type: 'trad', name: 'Goin Back', crag: 'Moorhill Quarry', notes: '' },
                { date: '2026-08-31', grade: 'S', type: 'trad', name: 'Shuffle', crag: 'Moorhill Quarry', notes: '' },
                { date: '2026-08-06', grade: 'E1', type: 'trad', name: 'No Alibi', crag: 'Moorhill Quarry', notes: '' }
            ] };
            // merged with the day in UKC unless switched off
            const session = (merged) => ({ id: 1, date: '2026-08-31', climbs: ['HS', 'S', 'VS'], ukcOff: merged ? undefined : true, rating: 3 });

            it('charts the trad app with no UKC logbook at all', () => {
                visitWith({ tradLog: [session(false)] });
                cy.get('#tradFigure').should('be.visible');
                cy.get('#ukcNote').should('not.be.visible');
                cy.get('#tradTotal').should('have.text', '3 trad climbs, 0 before');
                cy.get('#allLogs .log-entry').first().should('contain', 'Outside').and('contain', 'hardest VS');
            });

            it('counts both when the day is not on UKC', () => {
                visitWith({ ukcLogbook: logbook, tradLog: [session(false)] });
                cy.get('#tradTotal').should('have.text', '6 trad climbs, 0 before');
                cy.get('#allLogs .log-entry').should('have.length', 3);
            });

            it("merges the UKC day into the session, keeping the session's three over UKC's two", () => {
                visitWith({ ukcLogbook: logbook, tradLog: [session(true)] });
                // the app's three, and UKC's one from 6 Aug - not UKC's two from 31 Aug as well
                cy.get('#tradTotal').should('have.text', '4 trad climbs, 0 before');
                cy.get('#allLogs .log-entry').should('have.length', 2);
                cy.get('#allLogs .log-entry').first().should('contain', 'Outside').and('contain', '3 trad climbs')
                    .and('not.contain', 'merged with UKC');
                cy.get('#allLogs .log-entry').eq(1).should('contain', 'UKC').and('contain', '6 Aug');
            });

            it("takes UKC's routes that day as trad, and its note, when it has more, with the session's time", () => {
                const busier = { imported: '2026-09-13', leftOut: 0, climbs: logbook.climbs.map((climb) =>
                    climb.name === 'Goin Back' ? Object.assign({}, climb, { notes: 'Pumpy' }) : climb).concat(
                    [{ date: '2026-08-31', grade: '6a', type: 'sport', name: 'Sunny Side', crag: 'Moorhill Quarry', notes: '' }]) };
                visitWith({ ukcLogbook: busier, tradLog: [{ id: 1, date: '2026-08-31', climbs: ['VS'], rating: 3, minutes: 240 }] });
                // UKC's three routes from 31 Aug over the session's one - its sport 6a as E1,
                // since UKC labels them loosely - and its one from 6 Aug
                cy.get('#tradTotal').should('have.text', '4 trad climbs, 0 before');
                cy.get('#allLogs .log-entry').should('have.length', 2);
                cy.get('#allLogs .log-entry').first().should('contain', 'Outside').and('contain', '3 trad climbs')
                    .and('contain', 'hardest E1').and('contain', '4h 00m').and('not.contain', 'merged with UKC');
                // the session has no note of its own, so it shows UKC's
                cy.get('#allLogs .log-entry').first().find('summary').click();
                cy.get('#allLogs .log-entry').first().find('.log-note').should('be.visible').and('contain', 'Goin Back: Pumpy');
                // and no UKC session of its own left that day
                cy.get('#allLogs .log-entry').eq(1).should('contain', 'UKC').and('contain', '6 Aug');
                cy.get('#sportTotal').should('not.contain', '1 climb');
            });
        });

        describe('Grade conversions', function () {

            it('switches to routes in every system, scrolled sideways on a phone', () => {
                cy.visit(appUrl + '/training/progress/');
                cy.get('nav .icon-info').click();
                cy.get('label[for="conversions-route"]').click();
                cy.get('#boulderConversions').should('not.be.visible');
                cy.get('#routeConversions thead').should('contain', 'UIAA').and('contain', 'YDS').and('contain', 'French');
                cy.get('#routeConversions tbody tr').should('have.length', 17);
                cy.get('#routeConversions tbody tr').eq(6).should('contain', 'E1').and('contain', '5.10a to c');
                cy.get('#routeConversions tbody tr').eq(6).find('.swatch').should('have.class', 'band-hard');
                cy.get('#routeConversions tbody tr').eq(7).should('contain', 'VIIIb').and('contain', 'VI to VIsup').and('contain', '20 to 21');
                cy.viewport(375, 700);
                cy.get('#routeConversions .conversion-scroll').should(($box) => expect($box[0].scrollWidth).to.be.above($box[0].clientWidth))
                    .scrollTo('right');
                cy.contains('#routeConversions th', 'Brazilian').should('be.visible');
                cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(375));
            });
        });

        describe('Backup', function () {
            // extra seeds more for a test of its own
            function visitSeeded(extra) {
                cy.visit(progressUrl, {
                    onBeforeLoad(win) {
                        win.localStorage.setItem('boulderLog', JSON.stringify([{ id: 1, date: '2026-09-10', climbs: ['V2'], rating: 3 }]));
                        win.localStorage.setItem('boulderGradeSystem', 'font');
                        win.localStorage.setItem('boulderCurrent', JSON.stringify({ id: 9, date: '2026-09-13', climbs: [] }));
                        win.localStorage.setItem('ukcLogbook', JSON.stringify({ imported: '2026-09-01', climbs: [] }));
                        if (extra) { extra(win); }
                    }
                });
            }

            // a full load: Cypress doesn't put its clock back when a page the router swapped in reloads itself
            function restore(backup) {
                cy.visit(appUrl + '/training/profile/');
                waitForAccount();
                cy.get('#backupFile').selectFile({ contents: Cypress.Buffer.from(typeof backup === 'string' ? backup : JSON.stringify(backup)),
                    fileName: 'training-backup.json' }, { force: true });
            }

            it('saves every log and setting and the UKC logbook, without a session in progress', () => {
                visitSeeded((win) => {
                    win.localStorage.setItem('tabataLog', JSON.stringify([{ id: 2, date: '2026-09-11', work: 20, rest: 10, sets: 8 }]));
                    win.localStorage.setItem('tabataSettings', JSON.stringify({ work: 30, rest: 15, sets: 6 }));
                });
                openProfile();
                cy.get('#account').should('be.visible');
                cy.contains('#account button', 'SAVE').click();
                cy.readFile('cypress/downloads/training-backup-2026-09-13.json').then((backup) => {
                    expect(backup.backup).to.equal('multi-pitch training apps');
                    expect(backup.logs.boulderLog).to.deep.equal([{ id: 1, date: '2026-09-10', climbs: ['V2'], rating: 3 }]);
                    expect(backup.settings.boulderGradeSystem).to.equal('font');
                    expect(backup.logs.tabataLog).to.have.length(1);
                    expect(JSON.parse(backup.settings.tabataSettings)).to.deep.equal({ work: 30, rest: 15, sets: 6 });
                    expect(backup.logs).not.to.have.property('ukcLogbook');
                    expect(backup.ukc).to.deep.equal({ imported: '2026-09-01', climbs: [] });   // the file only, not the account's copy
                    expect(JSON.stringify(backup)).not.to.contain('boulderCurrent');
                });
            });

            it('restores a backup, adding only what is missing', () => {
                visitSeeded();
                restore({
                    backup: 'multi-pitch training apps', version: 1, saved: '2026-09-01',
                    logs: {
                        boulderLog: [{ id: 1, date: '2026-09-10', climbs: ['V9'], rating: 5 },   // already here
                                     { id: 7, date: '2026-08-01', climbs: ['V4'], rating: 2 }],
                        gilfordLog: [{ id: 4, date: '2026-08-12', climbs: [1, 3], rating: 4 }],
                        ukcLogbook: [{ id: 1, date: '2026-01-01' }]
                    },
                    settings: { boulderGradeSystem: 'british', tradGradeSystem: 'uiaa', ukcLogbook: 'x', somethingElse: 'x' }
                });
                // the page starts again, then says so
                cy.location('pathname').should('eq', '/training/profile/');
                cy.get('.toast').should('exist');
                cy.tick(100);
                cy.get('.toast').should('be.visible').and('contain', 'Backup restored: 2 sessions added');
                cy.window().then((win) => {
                    let boulders = JSON.parse(win.localStorage.getItem('boulderLog'));
                    expect(boulders.map((entry) => entry.id)).to.deep.equal([1, 7]);
                    expect(boulders[0].climbs).to.deep.equal(['V2']);   // the phone's own copy wins
                    expect(JSON.parse(win.localStorage.getItem('gilfordLog'))).to.have.length(1);
                    expect(win.localStorage.getItem('boulderGradeSystem')).to.equal('font');   // set here already
                    expect(win.localStorage.getItem('tradGradeSystem')).to.equal('uiaa');      // wasn't
                    expect(win.localStorage.getItem('ukcLogbook')).to.contain('2026-09-01');
                    expect(win.localStorage.getItem('somethingElse')).to.equal(null);
                });
                // and the same sessions again add nothing
                cy.tick(6000);
                cy.get('.toast').should('not.exist');
                restore({ backup: 'multi-pitch training apps', logs: { boulderLog: [{ id: 7, date: '2026-08-01', climbs: ['V4'] }] } });
                cy.get('.toast').should('exist');
                cy.tick(100);
                cy.get('.toast').should('be.visible').and('contain', 'Nothing new in that backup');
            });

            it('takes a UKC logbook from the file where there is none, or it was imported later', () => {
                const logbook = (imported, grade) => ({ imported: imported, climbs: [{ date: '2026-08-01', grade: grade, type: 'trad', name: '', crag: '', notes: '' }], leftOut: 0 });
                // restored once the page has started again and said so
                const restoreUkc = (ukc) => {
                    restore({ backup: 'multi-pitch training apps', logs: {}, ukc: ukc });
                    cy.get('.toast').should('exist');
                    cy.tick(6000);
                };
                const imported = (date, grade) => cy.window().should((win) => {
                    let here = JSON.parse(win.localStorage.getItem('ukcLogbook'));
                    expect(here.imported).to.equal(date);
                    if (grade) { expect(here.climbs[0].grade).to.equal(grade); }
                });
                // none here: the file's
                visitSeeded((win) => win.localStorage.removeItem('ukcLogbook'));
                restore({ backup: 'multi-pitch training apps', logs: {}, ukc: logbook('2026-08-20', 'VS') });
                cy.get('.toast').should('exist');
                cy.tick(100);
                cy.get('.toast').should('be.visible').and('contain', 'Log book added');   // no sessions, just the logbook
                cy.tick(6000);
                imported('2026-08-20', 'VS');
                // one imported earlier than this phone's is left
                visitSeeded();
                restoreUkc(logbook('2026-08-25', 'E1'));
                imported('2026-09-01');
                // one imported later replaces it
                restoreUkc(logbook('2026-09-10', 'HVS'));
                imported('2026-09-10', 'HVS');
                // and one that isn't a logbook is ignored
                restoreUkc({ imported: '2026-12-01', climbs: 'nope' });
                imported('2026-09-10', 'HVS');
            });

            it('turns away a file that is not a backup', () => {
                visitSeeded();
                restore('{"imported":"2026-09-01","climbs":[]}');
                cy.tick(100);
                cy.get('.toast').should('contain', "Couldn't restore that file: that is not a training apps backup");
                cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('boulderLog'))).to.have.length(1));
            });

            it('turns away a file that is not JSON, without the parser wording', () => {
                visitSeeded();
                restore('<html>not a backup</html>');
                cy.tick(100);
                cy.get('.toast').should('contain', "Couldn't restore that file: that is not a training apps backup")
                    .and('not.contain', 'JSON');
            });

            it('merges two backups: newer edits win, deletes win, settings go as a block', () => {
                visitSeeded();
                openProfile();   // loads common/backup.js
                cy.get('#account').should('have.class', 'open');
                cy.window().then((win) => {
                    const backup = (logs, more) => Object.assign({ backup: 'multi-pitch training apps', version: 2, logs: logs, settings: {} }, more);
                    let merged = win.mergeBackup(
                        backup({ boulderLog: [{ id: 1, date: '2026-09-01', climbs: ['V1'], updated: 200 },
                                              { id: 2, date: '2026-09-02', climbs: ['V2'], updated: 100 },
                                              { id: 3, date: '2026-09-03', climbs: ['V3'] }] },
                            { settings: { boulderGradeSystem: 'font', tradGradeSystem: 'british' }, settingsSaved: 50 }),
                        backup({ boulderLog: [{ id: 1, date: '2026-09-01', climbs: ['V9'], updated: 100 },   // older edit
                                              { id: 2, date: '2026-09-02', climbs: ['V8'], updated: 300 },   // newer edit
                                              { id: 3, date: '2026-09-03', climbs: ['V7'], updated: 300 },   // edited, but deleted here
                                              { id: 4, date: '2026-09-04', climbs: ['V4'] },                // only there
                                              { id: 5, climbs: ['V5'] }] },                                 // no date: not a session
                            { settings: { boulderGradeSystem: 'hueco', enduranceWall: 'x' }, settingsSaved: 90,
                              deleted: [{ key: 'boulderLog', id: 3, at: sessionDate.getTime() }, { key: 'boulderLog', id: 9, at: sessionDate.getTime() - 200 * 86400000 }] }));
                    expect(merged.version).to.equal(2);
                    expect(merged.logs.boulderLog.map((entry) => entry.id + ':' + entry.climbs[0])).to.deep.equal(['1:V1', '2:V8', '4:V4']);
                    expect(merged.settings).to.deep.equal({ boulderGradeSystem: 'hueco', tradGradeSystem: 'british', enduranceWall: 'x' });
                    expect(merged.settingsSaved).to.equal(90);
                    expect(merged.deleted.map((mark) => mark.id)).to.deep.equal([3]);   // the 200 day old one is let go
                    // undated settings, like a version 1 file's, only fill in
                    let filled = win.mergeBackup(backup({}, { settings: { boulderGradeSystem: 'font' } }),
                        backup({}, { settings: { boulderGradeSystem: 'hueco', tradGradeSystem: 'uiaa' } }));
                    expect(filled.settings).to.deep.equal({ boulderGradeSystem: 'font', tradGradeSystem: 'uiaa' });
                });
            });
        });

        describe('Account', function () {
            const identity = 'eu-west-1:0000-test';
            let calls;
            let stored;   // the account's copy, as DynamoDB holds it
            let putFails;

            // Cognito, the identity pool and DynamoDB, answered here so no run touches AWS
            function stubAws() {
                calls = [];
                stored = null;
                putFails = 0;
                cy.intercept({ method: 'OPTIONS', hostname: /\.amazonaws\.com$/ }, { statusCode: 204, headers: {
                    'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST',
                    'access-control-allow-headers': 'content-type,x-amz-target,x-amz-date,x-amz-security-token,x-amz-content-sha256,authorization' } });
                cy.intercept({ method: 'POST', hostname: /\.amazonaws\.com$/ }, (req) => {
                    let target = req.headers['x-amz-target'].split('.').pop();
                    let body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
                    calls.push({ target: target, body: body, signed: Boolean(req.headers.authorization) });
                    const answer = (reply) => req.reply({ statusCode: 200, headers: { 'access-control-allow-origin': '*' }, body: reply });
                    const refuse = (type) => req.reply({ statusCode: 400, headers: { 'access-control-allow-origin': '*' }, body: { __type: type, message: type } });
                    const tokens = { AuthenticationResult: { IdToken: 'id-token', AccessToken: 'access-token', RefreshToken: 'refresh-token', ExpiresIn: 3600 } };
                    switch (target) {
                        case 'InitiateAuth': return answer(tokens);
                        case 'GetId': return answer({ IdentityId: identity });
                        case 'GetCredentialsForIdentity': return answer({ IdentityId: identity, Credentials: {
                            AccessKeyId: 'AKIDTEST', SecretKey: 'secret', SessionToken: 'session', Expiration: sessionDate.getTime() / 1000 + 3600 } });
                        case 'GetItem': return answer(stored ? { Item: stored } : {});
                        case 'PutItem':
                            if (putFails > 0) {
                                putFails--;
                                return refuse('com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException');
                            }
                            stored = body.Item;
                            return answer({});
                        case 'DeleteItem': stored = null; return answer({});
                        default: return answer({});
                    }
                });
            }

            // The account's copy, packed as the page packs it
            function storeRemote(win, logs, version) {
                return win.gzip(JSON.stringify({ backup: 'multi-pitch training apps', version: 2, logs: logs, settings: {} }))
                    .then((packed) => { stored = { id: { S: identity }, data: { B: win.toBase64(packed) }, version: { N: String(version) } }; });
            }

            function remoteBackup(win) {
                return win.gunzip(stored.data.B).then((text) => JSON.parse(text));
            }

            function visitAccount(extra) {
                stubAws();
                cy.visit(progressUrl, {
                    onBeforeLoad(win) {
                        win.localStorage.setItem('boulderLog', JSON.stringify([{ id: 1, date: '2026-09-10', climbs: ['V2'] }]));
                        if (extra) { extra(win); }
                    }
                });
                openProfile();
                // account.js loads with the page
                cy.get('#account').should('have.class', 'open');
            }

            function signIn() {
                cy.get('#accountEmail').clear().type('climber@example.com');
                cy.get('#accountPassword').clear().type('Password123');
                cy.contains('#account button', 'SIGN IN').click();
            }

            const bioSeed = (sync) => (win) => {
                win.localStorage.setItem('bioWeights', JSON.stringify([{ id: 5, date: '2026-09-10', kg: 71.5, updated: 1 }]));
                win.localStorage.setItem('bioInjuries', JSON.stringify([{ id: 6, date: '2026-09-01', name: 'Finger', healed: false, updated: 1 }]));
                win.localStorage.setItem('bioScores', JSON.stringify([{ id: 'boulderLog-1-6', date: '2026-09-10', key: 'boulderLog', session: 1, injury: 6, score: 3, updated: 1 }]));
                win.localStorage.setItem('syncDeleted', JSON.stringify([{ key: 'bioWeights', id: 4, at: sessionDate.getTime() }]));
                if (sync) { win.localStorage.setItem('bioSync', JSON.stringify(sync)); }
            };
            const puts = () => calls.filter((call) => call.target === 'PutItem').length;

            it('keeps Bio off the server until its sync is on, and takes it off again', () => {
                visitAccount(bioSeed());
                signIn();
                cy.wrap(null).should(() => expect(puts()).to.equal(1));
                cy.window().then((win) => remoteBackup(win)).then((remote) => {
                    expect(remote.logs).to.have.all.keys('boulderLog');
                    expect(remote.deleted).to.deep.equal([]);
                    expect(JSON.stringify(remote)).not.to.contain('Finger').and.not.to.contain('71.5');
                });
                cy.get('#bioSync').should('not.be.checked').check({ force: true });
                cy.wrap(null).should(() => expect(puts()).to.equal(2));
                cy.window().then((win) => remoteBackup(win)).then((remote) => {
                    expect(remote.logs.bioWeights[0].kg).to.equal(71.5);
                    expect(remote.logs.bioInjuries[0].name).to.equal('Finger');
                    expect(remote.logs.bioScores[0].score).to.equal(3);
                });
                cy.tick(1000);
                cy.get('#bioSync').uncheck({ force: true });
                cy.get('.toast').should('contain', 'removed from the server');
                cy.wrap(null).should(() => expect(puts()).to.equal(3));
                cy.window().then((win) => {
                    expect(JSON.parse(win.localStorage.getItem('bioWeights'))).to.have.length(1);
                    return remoteBackup(win);
                }).then((remote) => {
                    expect(remote.logs).to.have.all.keys('boulderLog');
                    expect(remote.bioSync.on).to.equal(false);
                });
            });

            it('does not let an older on from another device undo Bio sync switched off, and takes its last copy in', () => {
                visitAccount(bioSeed({ on: false, at: 2000 }));
                cy.window().then((win) => win.gzip(JSON.stringify({ backup: 'multi-pitch training apps', version: 2, settings: { trainingGoalsOn: 'on' },
                    settingsSaved: sessionDate.getTime() + 1000, bioSync: { on: true, at: 1000 },
                    logs: { bioWeights: [{ id: 9, date: '2026-09-11', kg: 72, updated: 1 }] } }))
                    .then((packed) => { stored = { id: { S: identity }, data: { B: win.toBase64(packed) }, version: { N: '1' } }; }));
                signIn();
                cy.wrap(null).should(() => expect(puts()).to.equal(1));
                cy.get('#bioSync').should('not.be.checked');
                cy.get('#bioWeightLink').should('have.text', '72 kg');
                cy.window().then((win) => remoteBackup(win)).then((remote) => expect(remote.logs).to.have.all.keys('boulderLog'));
            });

            it('signs in as a submitted form, for a password manager to save', () => {
                visitAccount();
                cy.get('#accountEmail').type('climber@example.com');
                cy.get('#accountPassword').type('Password123{enter}');
                cy.get('[data-account="in"]').should('not.have.attr', 'hidden');
                cy.location('pathname').should('eq', '/training/profile/');
                // emptied once the form is out of sight
                cy.get('#accountPassword').should('have.value', '');
            });

            it('imports a UKC logbook from any app, loading what it needs', () => {
                stubAws();
                cy.visit(appUrl + '/training/profile/');   // no grades.js or ukc.js of its own, and a full load as restore() has
                waitForAccount();
                cy.get('.bottom-nav .profile-item').should('have.class', 'current');
                cy.get('#accountUkcStatus').should('not.be.visible');
                cy.get('#accountUkcFile').selectFile({ contents: Cypress.Buffer.from([
                    'Name,Grade,Style,Partner(empty),Notes,Date,Crag,County,Region,Country,Pitches,Type',
                    '"Hound Dog","HVS 5a","TR O/S",,,12/Sep/26,"Moorhill Quarry","Co. Down","Northern Ireland","Northern Ireland",1,Trad'
                ].join('\r\n')), fileName: 'dankni_Logbook_DLOG.csv' }, { force: true });
                cy.location('pathname').should('eq', '/training/progress/');
                cy.window().its('localStorage').invoke('getItem', 'ukcLogbook').should('contain', 'Hound Dog');
                openProfile();
                cy.get('#accountUkcStatus').should('not.have.attr', 'hidden');
                cy.get('#accountUkcImported').should('contain', 'Imported');
            });

            it('edges a wrong email or password in red, and sends nothing until they are right', () => {
                visitAccount();
                cy.get('#accountEmail').type('climber@example');
                cy.contains('#account button', 'SIGN IN').click();
                // --danger-ink, light or dark
                const red = (el) => expect(['rgb(161, 51, 51)', 'rgb(255, 143, 138)']).to.include(getComputedStyle(el[0]).borderTopColor);
                cy.get('#accountEmail').should('have.attr', 'aria-invalid', 'true').and(red);
                cy.get('[data-account="out"] .password-field').should(red);
                cy.then(() => expect(calls).to.have.length(0));
                cy.get('#accountEmail').type('.com');
                cy.get('#accountEmail').should('not.have.attr', 'aria-invalid');
                cy.get('#accountPassword').type('x');
                cy.get('#accountPassword').should('not.have.attr', 'aria-invalid');
                // a new password stays red until it meets the rules
                cy.contains('#account button', 'SIGN UP').click();
                cy.then(() => expect(calls).to.have.length(0));
                cy.contains('#account button', 'Forgot password').click();
                cy.wrap(null).should(() => expect(calls.map((call) => call.target)).to.deep.equal(['ForgotPassword']));
            });

            it('shows the password on request, and holds back a sign up short of the rules', () => {
                visitAccount();
                cy.get('#account .password-rules').first().should('not.be.visible');
                cy.get('#accountEmail').type('climber@example.com');
                cy.get('#accountPassword').type('password');
                cy.get('#account .password-rules').first().find('.met').should('have.length', 1);   // lowercase
                cy.get('[data-account="out"] .show-password').click().should('have.attr', 'aria-pressed', 'true');
                cy.get('#accountPassword').should('have.attr', 'type', 'text');
                cy.contains('#account button', 'SIGN UP').click();
                cy.then(() => expect(calls.filter((call) => call.target === 'SignUp')).to.have.length(0));
                cy.get('#accountPassword').type('Climb1!');
                cy.get('#account .password-rules').first().find('.met').should('have.length', 4);
                cy.get('[data-account="out"] .show-password').click();
                cy.get('#accountPassword').should('have.attr', 'type', 'password');
                cy.tick(2000);   // the bot check: no sign up within 2 s of the first key
                cy.contains('#account button', 'SIGN UP').click();
                cy.get('[data-account="code"]').should('not.have.attr', 'hidden');
                cy.then(() => expect(calls.find((call) => call.target === 'SignUp').body.Password).to.equal('passwordClimb1!'));
            });

            it('sends no sign up from a form filled in without typing', () => {
                visitAccount();
                cy.get('#accountEmail').invoke('val', 'climber@example.com');
                cy.get('#accountPassword').invoke('val', 'passwordClimb1!');
                cy.tick(2000);
                cy.contains('#account button', 'SIGN UP').click();
                cy.get('[data-account="code"]').should('have.attr', 'hidden');
                cy.then(() => expect(calls.filter((call) => call.target === 'SignUp')).to.have.length(0));
            });

            it('signs in, merges the account copy in, and writes the merge back', () => {
                visitAccount((win) => {
                    win.localStorage.setItem('syncDeleted', JSON.stringify([{ key: 'boulderLog', id: 3, at: sessionDate.getTime() }]));
                    win.localStorage.setItem('ukcLogbook', JSON.stringify({ imported: '2026-09-01', climbs: [] }));
                });
                cy.get('[data-account="out"]').should('not.have.attr', 'hidden');
                cy.window().then((win) => storeRemote(win, { boulderLog: [{ id: 2, date: '2026-09-11', climbs: ['V5'] },
                    { id: 3, date: '2026-09-12', climbs: ['V6'] }], tradLog: [{ id: 4, date: '2026-09-09', climbs: [] }] }, 3));
                signIn();
                cy.get('[data-account="in"]').should('not.have.attr', 'hidden');
                cy.get('#accountEmailShown').should('have.text', 'climber@example.com');
                cy.get('#accountLastSynced').should('contain', 'Last synced');
                cy.window().then((win) => {
                    expect(win.localStorage.getItem('accountRefresh')).to.equal('refresh-token');
                    expect(win.localStorage.getItem('accountIdentity')).to.equal(identity);
                    // the deleted one stays deleted
                    expect(JSON.parse(win.localStorage.getItem('boulderLog')).map((entry) => entry.id)).to.deep.equal([1, 2]);
                    expect(JSON.parse(win.localStorage.getItem('tradLog'))).to.have.length(1);
                    let put = calls.find((call) => call.target === 'PutItem');
                    expect(put.signed).to.equal(true);
                    expect(put.body.Key).to.equal(undefined);
                    expect(put.body.Item.id.S).to.equal(identity);
                    expect(put.body.Item.version.N).to.equal('4');
                    expect(put.body.ConditionExpression).to.equal('version = :seen');
                    expect(put.body.ExpressionAttributeValues[':seen'].N).to.equal('3');
                    return remoteBackup(win);
                }).then((remote) => {
                    expect(remote.logs.boulderLog.map((entry) => entry.id)).to.deep.equal([1, 2]);
                    expect(remote.deleted.map((mark) => mark.id)).to.deep.equal([3]);
                    expect(remote).not.to.have.property('ukc');   // the backup file has it, the account's copy doesn't
                });
                cy.get('.bottom-nav .bottom-nav-item').eq(1).click();
                cy.contains('#allLogs .log-entry', '11 Sep').should('contain', '1 boulder');
            });

            it('reads and merges again when another phone wrote first', () => {
                visitAccount();
                cy.window().then((win) => storeRemote(win, { boulderLog: [{ id: 2, date: '2026-09-11', climbs: ['V5'] }] }, 1));
                cy.then(() => { putFails = 1; });
                signIn();
                cy.get('[data-account="in"]').should('not.have.attr', 'hidden');
                cy.window().then((win) => {
                    expect(calls.filter((call) => call.target === 'GetItem')).to.have.length(2);
                    expect(calls.filter((call) => call.target === 'PutItem')).to.have.length(2);
                    return remoteBackup(win);
                }).then((remote) => expect(remote.logs.boulderLog.map((entry) => entry.id)).to.deep.equal([1, 2]));
            });

            it('writes nothing when the account copy already matches', () => {
                visitAccount();
                cy.window().then((win) => storeRemote(win, { boulderLog: [{ id: 1, date: '2026-09-10', climbs: ['V2'] }] }, 5));
                signIn();
                cy.get('[data-account="in"]').should('not.have.attr', 'hidden');
                cy.then(() => expect(calls.filter((call) => call.target === 'PutItem')).to.have.length(0));
            });

            it('first write only lands if there is still no copy', () => {
                visitAccount();
                signIn();
                cy.get('[data-account="in"]').should('not.have.attr', 'hidden');
                cy.then(() => {
                    let put = calls.find((call) => call.target === 'PutItem');
                    expect(put.body.ConditionExpression).to.equal('attribute_not_exists(id)');
                    expect(put.body.Item.version.N).to.equal('1');
                });
            });

            it('syncs from an app a few seconds after a session is deleted', () => {
                stubAws();
                cy.visit(appUrl + '/training/boulder/', {
                    onBeforeLoad(win) {
                        win.localStorage.setItem('boulderLog', JSON.stringify([{ id: 1, date: '2026-09-10', climbs: ['V2'] }, { id: 2, date: '2026-09-11', climbs: ['V3'] }]));
                        win.localStorage.setItem('accountRefresh', 'refresh-token');
                        win.localStorage.setItem('accountIdentity', identity);
                    }
                });
                // the sync on load
                cy.window({ timeout: 15000 }).should((win) => expect(win.localStorage.getItem('accountLastSync')).not.to.equal(null));
                cy.then(() => { calls = []; });
                cy.get('nav .icon-info').click();
                cy.get('#log [data-log="delete"]').first().click({ force: true });
                cy.tick(100);
                cy.get('.toast.danger .toast-confirm').should('have.text', 'DELETE').click();
                cy.window().then((win) => {
                    expect(JSON.parse(win.localStorage.getItem('syncDeleted')).map((mark) => mark.id)).to.have.length(1);
                    expect(calls).to.have.length(0);
                });
                cy.tick(5000);
                cy.window().should(() => expect(calls.filter((call) => call.target === 'PutItem')).to.have.length(1));
                cy.window().then((win) => remoteBackup(win)).then((remote) => {
                    expect(remote.logs.boulderLog).to.have.length(1);
                    expect(remote.deleted).to.have.length(1);
                });
            });

            it('signs out, and deletes the account, keeping the sessions here', () => {
                visitAccount();
                signIn();
                cy.get('[data-account="in"]').should('not.have.attr', 'hidden');
                cy.contains('#account button', 'Delete account').click();
                cy.get('#accountDeleteField').should('be.visible').type('delet');
                cy.tick(100);
                cy.get('.toast.danger').should('not.exist');
                cy.get('#accountDeleteField').type('E');
                cy.tick(100);
                cy.get('#accountDeleteField').should('not.be.visible');
                cy.get('.toast.danger .toast-confirm').should('have.text', 'DELETE').click();
                cy.get('[data-account="out"]').should('not.have.attr', 'hidden');
                cy.window().then((win) => {
                    expect(calls.some((call) => call.target === 'DeleteItem' && call.body.Key.id.S === identity)).to.equal(true);
                    expect(calls.find((call) => call.target === 'DeleteUser').body.AccessToken).to.equal('access-token');
                    expect(win.localStorage.getItem('accountRefresh')).to.equal(null);
                    expect(win.localStorage.getItem('accountIdentity')).to.equal(null);
                    expect(JSON.parse(win.localStorage.getItem('boulderLog'))).to.have.length(1);
                    expect(stored).to.equal(null);
                });
                signIn();
                cy.get('[data-account="in"]').should('not.have.attr', 'hidden');
                cy.contains('#account button', 'Sign out').click();
                cy.get('[data-account="out"]').should('not.have.attr', 'hidden');
                cy.window().then((win) => {
                    expect(calls.find((call) => call.target === 'RevokeToken').body.Token).to.equal('refresh-token');
                    expect(win.localStorage.getItem('accountRefresh')).to.equal(null);
                    expect(JSON.parse(win.localStorage.getItem('boulderLog'))).to.have.length(1);
                });
            });
        });

        it('reorders the apps from a long press, and keeps the order once saved', () => {
            cy.visit(overviewUrl);
            cy.get('#saveOrder').should('not.be.visible');
            cy.get('.apps li').eq(0).find('.app-card').trigger('pointerdown', { button: 0 });
            cy.tick(500);
            cy.get('body').should('have.class', 'reordering');
            cy.get('.apps .drag-handle').should('have.length', 9).first().should('have.attr', 'aria-label', 'Move Gym Session');
            cy.get('#saveOrder').should('be.visible').and('have.text', 'Save order');
            cy.document().trigger('pointerup');
            cy.get('.apps li').eq(1).find('.app-card').click();   // goes nowhere while reordering
            cy.location('pathname').should('eq', '/training/');

            // dragged by its handle onto the third card
            cy.get('.apps li').eq(2).then(([target]) => {
                let box = target.getBoundingClientRect();
                cy.get('.apps li').eq(0).find('.drag-handle').trigger('pointerdown', { pointerId: 1, scrollBehavior: false });
                cy.get('.apps').trigger('pointermove', { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2, scrollBehavior: false });
                cy.document().trigger('pointerup');
            });
            cy.get('.apps li').eq(2).should('contain', 'Gym Session');
            cy.get('.apps li').eq(2).find('.drag-handle').focus().trigger('keydown', { key: 'ArrowUp' });
            cy.get('.apps li').eq(1).should('contain', 'Gym Session');

            cy.get('#saveOrder').click();
            cy.get('body').should('not.have.class', 'reordering');
            cy.get('.apps .drag-handle').should('not.exist');
            cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('trainingAppOrder')).slice(0, 2))
                .to.deep.equal(['/training/gilford/', '/training/boulder/']));
            cy.reload();
            cy.get('.apps li').eq(1).should('contain', 'Gym Session');
            cy.get('.apps li').eq(0).should('contain', 'Gilford Wall');
        });

        it('removes apps while reordering, and adds them back from the cog', () => {
            cy.visit(overviewUrl);
            cy.get('#removedApps').should('not.be.visible');
            cy.get('.apps li').eq(0).find('.app-card').trigger('pointerdown', { button: 0 });
            cy.tick(500);
            cy.document().trigger('pointerup');
            cy.get('.apps .remove-app').first().should('have.attr', 'aria-label', 'Remove Gym Session').click();
            cy.tick(50);
            cy.get('.toast.danger').should('contain', 'Are you sure? Removed apps can be re-added using the cog');
            cy.get('.toast.danger .toast-reject').click();
            cy.get('.apps li').eq(0).should('be.visible');
            cy.get('.apps .remove-app').first().click();
            cy.tick(50);
            cy.get('.toast.danger.shown .toast-confirm').should('have.text', 'REMOVE').click();
            cy.get('.apps li').eq(0).should('not.be.visible');
            cy.get('.apps li:visible').first().should('contain', 'Gilford Wall');
            cy.get('#saveOrder').click();
            cy.reload();
            cy.get('.apps li:visible').should('have.length', 8).first().should('contain', 'Gilford Wall');
            cy.get('nav .icon-cog').click();
            cy.contains('summary', 'Add removed apps').click();
            cy.get('#removedAppList button').should('have.length', 1).and('have.text', 'Gym Session').click();
            cy.get('#removedAppList button').should('not.exist');
            cy.get('#removedApps').should('not.be.visible');
            cy.get('.apps li:visible').should('have.length', 9).first().should('contain', 'Gym Session');
            cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('trainingRemovedApps'))).to.deep.equal([]));
        });

        it('counts v179.10 after v179.9, and an older undotted version before both', () => {
            const names = ['training-v177', 'training-v179.9', 'training-v179.10'];
            cy.visit(overviewUrl);
            cy.window().then((win) => Promise.all(names.map((name) => win.caches.open(name))));
            cy.reload();
            cy.get('#appVersion').should('have.text', 'App version: v179.10');
            cy.window().then((win) => Promise.all(names.map((name) => win.caches.delete(name))));
        });

        describe('UKC logbook', function () {
            // Rows from a real export: quoted notes with "" and a line break in
            // them, sport routes, trad routes graded French and UIAA, a boulder, and
            // a date UKC only knows the year of.
            const csv = [
                'Name,Grade,Style,Partner(empty),Notes,Date,Crag,County,Region,Country,Pitches,Type',
                '"Goin Back","HS 4b","Lead O/S",,"Nice route, a little pumpy, good fun",31/Aug/26,"Moorhill Quarry","Co. Down","Northern Ireland","Northern Ireland",1,Trad',
                'Shuffle,"S 4a","Lead O/S",,,31/Aug/26,"Moorhill Quarry","Co. Down","Northern Ireland","Northern Ireland",1,Trad',
                '"No Alibi","E1 5b","Lead rpt",,"Nice line, the ""gear"" is fine.',
                'Second line of the note",06/Aug/26,"Moorhill Quarry","Co. Down","Northern Ireland","Northern Ireland",1,Trad',
                'Scorpion,4c,AltLd,,,26/Jan/26,"Vall de Guadar (Echo Valley)",Benidorm,"Costa Blanca",Spain,4,Sport',
                '"Diedro UBSA",5c,"AltLd O/S",,,09/Feb/25,"Penon de Ifach",Calpe,"Costa Blanca",Spain,10,Sport',
                '"Casca la basca",6a+,Lead,,,30/Apr/16,"Arico - Upper Gorge",Tenerife,"Canary Islands",Spain,1,Sport',
                '"Via Normal",4b,"AltLd O/S",,,06/Jul/25,"El Catedral",Tenerife,"Canary Islands",Spain,5,Trad',
                '"Via Steger",IV+,,,,12/Aug/20,"Sella Towers",Dolomites,North,Italy,7,Trad',
                '"Finger Stain","6b+ 5c","TR O/S",,,25/Jul/16,"Harrison\'s Rocks","East Sussex","South-East England",England,1,Trad',
                '"The One They Call the White Hair","VS 4c","Lead O/S",,,???/2024,"Hen Mountain","Co. Down","Northern Ireland","Northern Ireland",1,Trad',
                '"The Prow",f6A,"Sent O/S",,,24/Jul/25,"Bloody Bridge Boulders","Co. Down","Northern Ireland","Northern Ireland",1,Bouldering'
            ].join('\r\n');

            // A second export, to show a new one replaces the first
            const later = [
                'Name,Grade,Style,Partner(empty),Notes,Date,Crag,County,Region,Country,Pitches,Type',
                '"Hound Dog","HVS 5a","TR O/S",,,12/Sep/26,"Moorhill Quarry","Co. Down","Northern Ireland","Northern Ireland",1,Trad'
            ].join('\r\n');

            // The import is in the trad app: choose the file there - it reloads
            // once the logbook is saved - then come back to the progress page
            function choose(text) {
                let firstClimb = text.split('\r\n')[1].split(',')[0].replace(/"/g, '');
                cy.visit(appUrl + '/training/trad/');
                cy.get('#ukcFile').selectFile({ contents: Cypress.Buffer.from(text), fileName: 'dankni_Logbook_DLOG.csv' },
                    { force: true });
                cy.window().its('localStorage').invoke('getItem', 'ukcLogbook').should('contain', firstClimb);
                cy.visit(progressUrl);
            }

            it('charts the trad climbs, turning only UIAA grades British', () => {
                choose(csv);
                cy.get('#performance').should('be.visible');
                cy.get('#tradFigure').should('be.visible');
                // HS, S, E1, and IV+ as HS. French 4b and the one with only a year are
                // left out; sandstone's 6b+ 5c, top roped, is a sport climb.
                cy.get('label[for="range-all"]').click();
                labels('#tradChart').should('deep.equal', ['VD', 'S', 'HS', 'VS', 'HVS', 'E1', 'E2']);
                cy.get('#tradTotal').should('have.text', '4 trad climbs');
                cy.get('#ukcImported').should('contain', 'Imported from UKC on 13 Sep 2026.')
                    .and('contain', '2 climbs left out');
            });

            it('adds the sport climbs to the sport chart', () => {
                choose(csv);
                // 4c as 4+, 5c as 5+, 6a+ as it is, and sandstone's 6b+ 5c, top roped, as 6b+
                cy.get('label[for="range-all"]').click();
                cy.get('#sportTotal').should('have.text', '4 climbs');
                labels('#sportChart').should('include.members', ['4+', '5+', '6a+', '6b+']);
                cy.window().then((win) => {
                    let stain = JSON.parse(win.localStorage.getItem('ukcLogbook')).climbs.find((climb) => climb.name === 'Finger Stain');
                    expect(stain).to.include({ type: 'sport', grade: '6b+' });
                });
            });

            it('adds the boulders to the boulder chart, each as the nearest V', () => {
                choose([
                    'Name,Grade,Style,Partner(empty),Notes,Date,Crag,County,Region,Country,Pitches,Type',
                    '"The Prow",f6A,"Sent O/S",,,24/Jul/25,"Bloody Bridge Boulders","Co. Down","Northern Ireland","Northern Ireland",1,Bouldering',
                    '"Buttercup Traverse Low",f6A+,"Sent O/S",,,19/Jun/25,Altataggart,"Co. Down","Northern Ireland","Northern Ireland",1,Bouldering',
                    'B3,f3,"Sent O/S",,,19/Jun/25,Altataggart,"Co. Down","Northern Ireland","Northern Ireland",1,Bouldering',
                    'Overhang,V5,"Sent",,,19/Jun/25,Altataggart,"Co. Down","Northern Ireland","Northern Ireland",1,Bouldering',
                    'Mystery,5c,"Sent",,,19/Jun/25,Altataggart,"Co. Down","Northern Ireland","Northern Ireland",1,Bouldering',
                    'Split,"f6B/+","Sent",,,19/Jun/25,Altataggart,"Co. Down","Northern Ireland","Northern Ireland",1,Bouldering',
                    'Range,V3-4,"Sent",,,19/Jun/25,Altataggart,"Co. Down","Northern Ireland","Northern Ireland",1,Bouldering',
                    'Nonsense,banana,"Sent",,,19/Jun/25,Altataggart,"Co. Down","Northern Ireland","Northern Ireland",1,Bouldering'
                ].join('\r\n'));
                cy.window().then((win) => {
                    let grades = JSON.parse(win.localStorage.getItem('ukcLogbook')).climbs.map((climb) => climb.type + ' ' + climb.grade);
                    // f6A and f6A+ as V3, f3 as V0, V5 as it is, a British 5c by the gym table,
                    // f6B/+ as the lower, V3-4 as V3 - and no grade at all left out
                    expect(grades).to.deep.equal(['boulder V3', 'boulder V3', 'boulder V0', 'boulder V5', 'boulder V5', 'boulder V4', 'boulder V3']);
                });
                cy.get('label[for="range-all"]').click();
                cy.get('#boulderTotal').should('have.text', '7 boulders');
                cy.get('#ukcImported').should('contain', '1 climb left out');
                cy.contains('#allLogs .log-entry', '19 Jun').should('contain', '6 boulders')
                    .and('contain', 'hardest Overhang (V5)');
            });

            it('adds each day climbed to the sessions', () => {
                choose(csv);
                cy.get('#sessions').should('be.visible');
                // eight days: the two climbs on 31 Aug are one session
                cy.get('#allLogs .log-entry').should('have.length', 8);
                cy.contains('#allLogs .log-entry', '24 Jul').should('contain', '1 boulder');
                cy.get('#allLogs .log-entry').first().should('contain', '31 Aug')
                    .and('contain', 'UKC').and('contain', '2 trad climbs')
                    .and('contain', 'hardest Goin Back (HS) · Moorhill Quarry');
            });

            it('puts the notes of the hardest climb of the day on its session', () => {
                choose(csv);
                // UKC exports no rating, so its days have no stars to show
                cy.get('#allLogs .log-entry').first().find('.rating-face').should('not.exist');
                cy.get('#allLogs .log-entry').first().find('summary').click();
                cy.get('#allLogs .log-entry').first().find('.log-note').should('be.visible')
                    .and('contain', 'Goin Back: Nice route, a little pumpy, good fun');
                // a day whose hardest climb has no notes has no note
                cy.get('#allLogs .log-entry').eq(2).should('contain', '26 Jan').find('.log-note').should('not.exist');
            });

            it('keeps the name, date, grade, type, crag and notes of each climb', () => {
                choose(csv);
                cy.get('#tradFigure').should('be.visible');
                cy.window().then((win) => {
                    let saved = win.localStorage.getItem('ukcLogbook');
                    expect(saved).not.to.contain('Northern Ireland');   // the region, and the rest, stay in UKC
                    expect(JSON.parse(saved).climbs[0]).to.deep.equal({ date: '2026-08-31', grade: 'HS', type: 'trad',
                        name: 'Goin Back', crag: 'Moorhill Quarry', notes: 'Nice route, a little pumpy, good fun' });
                });
            });

            it('replaces the last import with a new one', () => {
                choose(csv);
                cy.get('#tradTotal').should('have.text', '3 trad climbs, 0 before');
                choose(later);
                cy.get('#tradTotal').should('have.text', '1 trad climb, 0 before');
                cy.get('#sportChart').should('contain', 'No climbs in the last year');
                cy.get('#allLogs .log-entry').should('have.length', 1);
            });

            it('can be removed again', () => {
                choose(csv);
                cy.contains('#tradFigure button', 'Remove').click();
                cy.tick(100);
                cy.get('.toast.danger').should('contain', 'Remove the imported UKC logbook from this device?');
                cy.get('.toast.danger .toast-confirm').click();
                cy.get('#performance .range-picker').should('not.be.visible');
                cy.get('#progressEmpty').should('be.visible');
                cy.window().then((win) => expect(win.localStorage.getItem('ukcLogbook')).to.equal(null));
                cy.get('#sessions').should('not.be.visible');
            });
        });
    });

    describe('Falls and ascent style', function () {
        // the waffle by a climb opened, and one of fall, dog, tick or flash picked
        const mark = (climb, style) => ['#ascent-' + climb + ' .ascent-open', '#ascent-' + climb + ' [data-style="' + style + '"]'];

        it('marks falls, dogs, ticks and flashes by each grade in the gym, and saves them with the session', () => {
            cy.visit(appUrl + '/training/boulder/');
            cy.get('#primaryButton').click();
            cy.get('.ascent').should('not.exist');
            cy.get('nav .icon-cog').click();
            cy.get('#trackFalls').check({ force: true });
            cy.get('nav .icon-cog').click();
            cy.get('#grades').should('have.css', 'grid-template-columns').and('not.contain', ' ');
            // the undo in place of the minus, on no climb until one is marked
            cy.get('#row-V3 .grade-minus').should('not.be.visible');
            cy.get('.ascent[data-last]').should('not.exist');
            cy.get('#ascent-V3 .ascent-open').click();
            cy.get('#ascentScrim').should('be.visible');
            // no dog on a boulder
            cy.get('#ascent-V3 .ascent-menu .ascent-label').then((labels) => expect([...labels].map((each) => each.textContent)).to.deep.equal(['Fall', 'Tick', 'Flash']));
            cy.get('#ascent-V3 .ascent-style svg').should('have.length', 3);
            // fanned out to the left of the waffle, labels left of each, and over the greyed page
            cy.get('#ascent-V3 .ascent-open').then((waffle) => {
                let centre = waffle[0].getBoundingClientRect();
                cy.wait(400);
                cy.get('#ascent-V3 .ascent-style').each((button) => {
                    let dot = button[0].querySelector('.ascent-dot').getBoundingClientRect();
                    let label = button[0].querySelector('.ascent-label').getBoundingClientRect();
                    expect(dot.left + dot.width / 2).to.be.at.most(centre.left + centre.width / 2 + 1);
                    expect(label.right).to.be.at.most(dot.left);
                    expect(button[0].ownerDocument.elementFromPoint(dot.left + dot.width / 2, dot.top + dot.height / 2).closest('.ascent-style')).to.equal(button[0]);
                });
            });
            // a tap on the grey closes it
            cy.get('#ascentScrim').click();
            cy.get('#ascent-V3 .ascent-menu').should('not.be.visible');
            cy.get('#ascentScrim').should('not.be.visible');
            // three falls, the last undone
            tap(...mark('V3', 'fall'), ...mark('V3', 'fall'), ...mark('V3', 'fall'));
            cy.get('#ascent-V3').should('have.attr', 'data-last');
            tap('#ascent-V3 .ascent-undo');
            cy.get('#ascent-V3 .ascent-falls').should('have.text', '2');
            cy.get('#row-V3 .grade-count').should('have.text', '');
            // a tick, a flash and a plain tap all send it; the undo then takes back the last of them
            tap(...mark('V3', 'tick'), ...mark('V3', 'flash'), '#row-V3 .grade-add', '#ascent-V3 .ascent-undo');
            cy.get('#row-V3 .grade-count').should(($count) => expect($count[0].firstChild.textContent).to.equal('2'));
            // one of the two flashed, in amber with a bolt under the count
            cy.get('#row-V3 .grade-flash').should('have.text', '50%').and(($flash) => expect(getComputedStyle($flash[0]).color).to.be.oneOf(['rgb(168, 118, 0)', 'rgb(237, 161, 0)'])).find('svg').should('exist');
            cy.get('#row-V2 .grade-flash').should('not.exist');
            // the undo moves to the climb marked last, and back as that is undone
            tap(...mark('V2', 'fall'));
            cy.get('.ascent[data-last]').should('have.length', 1).and('have.id', 'ascent-V2');
            cy.get('#ascent-V3 .ascent-undo').should('not.be.visible');
            tap('#ascent-V2 .ascent-undo');
            cy.get('#ascent-V2 .ascent-falls').should('not.exist');
            cy.get('.ascent[data-last]').should('have.id', 'ascent-V3');
            // the sport ladder keeps its dog
            cy.get('label[for="tab-sport"]').click();
            cy.get('#ascent-6a .ascent-open').click();
            cy.get('#ascent-6a .ascent-menu .ascent-label').then((labels) => expect([...labels].map((each) => each.textContent)).to.deep.equal(['Fall', 'Dog', 'Tick', 'Flash']));
            cy.get('#ascentScrim').click();
            finish();
            cy.get('#summaryClimbs .chart .flashes').should('have.length', 1).and('have.text', '1').find('path').should('exist');
            cy.get('#summaryClimbs .chart .falls').then((falls) => expect([...falls].map((each) => each.textContent)).to.deep.equal(['Falls', '2']));
            // rated with a face, under the title and note
            cy.get('#sessionComment ~ .rating-row .rating-bar .rating-option').should('have.length', 5).each((option) => expect(option.find('svg')).to.have.length(1));
            cy.get('#rate5').click();
            cy.get('#rate5').should('have.class', 'active').and('have.attr', 'aria-pressed', 'true');
            cy.get('#saveSession').click();
            cy.window().then((win) => {
                let entry = JSON.parse(win.localStorage.getItem('boulderLog'))[0];
                expect(entry.falls).to.deep.equal({ V3: 2 });
                expect(entry.ascents).to.deep.equal({ V3: ['fall', 'fall', 'tick', 'flash'] });
                expect(entry.climbs).to.deep.equal(['V3', 'V3']);
                expect(win.localStorage.getItem('boulderTrackFalls')).to.equal('true');
            });
            cy.get('#log .log-line').should('contain', '1 flash').and('not.contain', 'falls');   // the summary says its flashes, not its falls
            cy.get('#log .rating-face.rating-5').should('have.length', 1);
            // reopened, its falls come back with it
            logEdit().click();
            cy.get('#ascent-V3 .ascent-falls').should('have.text', '2');
        });

        it('puts the waffle under each route on the tick list, a second style changing the tick, and in Dans Loft and Outside', () => {
            cy.visit(appUrl + '/training/gilford/', { onBeforeLoad: (win) => win.localStorage.setItem('gilfordTrackFalls', 'true') });
            cy.get('#primaryButton').click();
            cy.get('#route1').parent('.route-cell').find('.ascent-open').should('exist');
            tap(...mark(1, 'fall'));
            cy.get('#ascent-1 .ascent-falls').should('have.text', '1');
            tap(...mark(1, 'dog'));
            cy.get('#route1').should('have.class', 'ticked');
            tap(...mark(1, 'flash'));
            cy.window().should((win) => {
                let current = JSON.parse(win.localStorage.getItem('gilfordCurrent'));
                expect(current.falls).to.deep.equal({ 1: 1 });
                expect(current.climbs).to.deep.equal([1]);
                expect(current.ascents).to.deep.equal({ 1: ['fall', 'flash'] });
            });
            // undone a step at a time: back to a dog, unticked, then the fall
            tap('#ascent-1 .ascent-undo');
            cy.window().should((win) => expect(JSON.parse(win.localStorage.getItem('gilfordCurrent')).ascents).to.deep.equal({ 1: ['fall', 'dog'] }));
            tap('#ascent-1 .ascent-undo');
            cy.get('#route1').should('not.have.class', 'ticked');
            tap('#ascent-1 .ascent-undo');
            cy.get('#ascent-1 .ascent-falls').should('not.exist');
            cy.get('.ascent[data-last]').should('not.exist');
            ['dansloft', 'trad'].forEach((name) => {
                cy.visit(appUrl + '/training/' + name + '/', { onBeforeLoad: (win) => win.localStorage.setItem(name === 'trad' ? 'tradTrackFalls' : 'dansLoftTrackFalls', 'true') });
                cy.get('#primaryButton').click();
                cy.get('.ascent').should('have.length.greaterThan', 3);
                cy.get('.ascent .ascent-open').first().click();
                cy.get('.ascent.open [data-style="dog"]').should(name === 'dansloft' ? 'not.exist' : 'exist');
                cy.get('.ascent.open [data-style="fall"]').click();
                cy.get('.ascent-falls').should('have.length', 1);
                cy.get('.ascent .ascent-open').first().click();
                cy.get('.ascent.open [data-style="flash"]').click();
                cy.get('.grade-flash').should('have.length', 1).and('have.text', '100%');
            });
        });

        it('leaves dogs, flashes and falls off the progress page charts', () => {
            cy.visit(appUrl + '/training/progress/', {
                onBeforeLoad(win) {
                    win.localStorage.setItem('boulderLog', JSON.stringify([{ id: 1, date: '2026-09-12', climbs: ['V3', 'V3'], sport: [],
                        falls: { V3: 1, V5: 3 }, ascents: { V3: ['fall', 'dog', 'flash'], V5: ['fall', 'fall', 'fall'] }, rating: 0 }]));
                }
            });
            cy.get('#boulderTotal').should('have.text', '2 boulders, 0 before');
            cy.get('#boulderChart .bar').should('exist');
            cy.get('#boulderChart .bar.dog').should('not.exist');
            cy.get('#boulderChart .flashes').should('not.exist');
            cy.get('#boulderChart .falls').should('not.exist');
        });

        it('never cheers a dog, nor counts one as the grade to beat', () => {
            cy.visit(appUrl + '/training/boulder/', {
                onBeforeLoad(win) {
                    win.localStorage.setItem('boulderTrackFalls', 'true');
                    // a 7a saved, but dogged: 6a is the hardest clean one
                    win.localStorage.setItem('boulderLog', JSON.stringify([{ id: 1, date: '2026-09-01', climbs: [], sport: ['6a', '7a'], ascents: { '7a': ['dog'] }, rating: 0 }]));
                }
            });
            cy.get('#primaryButton').click();
            cy.get('label[for="tab-sport"]').click();
            tap(...mark('6c', 'dog'));
            cy.tick(100);
            cy.get('.toast').should('not.exist');
            // the 6c dogged this session is no clean 6c to beat either
            tap(...mark('6c', 'tick'));
            cy.tick(100);
            cy.get('.toast').should('have.length', 1).and('contain', "Wow, that's the highest grade we have seen you tick! Congrats.");
        });

        it('leaves the falls off the watch', () => {
            cy.visit(appUrl + '/training/boulder/', { onBeforeLoad: (win) => { win.localStorage.setItem('boulderTrackFalls', 'true'); fakeBangle(win); } });
            cy.get('#primaryButton').click();
            connectWatch();
            tap(...mark('V3', 'fall'));
            cy.window().should((win) => expect(JSON.stringify(lastState(win))).not.to.contain('fall'));
        });
    });

    describe('Max pull', function () {
        const maxPullUrl = appUrl + '/training/maxpull/';
        // a saved reading's fold opened, and its Edit
        const openLogEntry = (id) => {
            cy.get(`#log [data-log="edit"][data-id="${id}"]`).closest('details').find('summary').click();
            cy.get(`#log [data-log="edit"][data-id="${id}"]`).click();
        };

        it('saves one reading of each a day, typed in, and charts the days', () => {
            cy.visit(maxPullUrl, { onBeforeLoad: (win) => win.localStorage.setItem('maxPullLog', JSON.stringify([{ id: 1, date: '2026-09-01', left: 30, right: 28, hang: 70 }])) });
            // the chart and START to begin with
            cy.get('#pullHistory .chart').should('be.visible');
            cy.get('#pullLeft').should('not.be.visible');
            cy.get('#discard').should('not.be.visible');
            cy.get('#primaryButton').click();
            cy.get('#pullHistory').should('not.be.visible');
            cy.get('#discard').should('be.visible');
            cy.get('#pullDate').should('have.value', '2026-09-13');
            // load cell to start with: the arms, the one not picked greyed out
            cy.get('#pullMode-loadcell').should('be.checked');
            cy.get('#pullHang').should('not.be.visible');
            cy.get('#pullArm-left').should('be.checked');
            cy.get('#pullLeft').type('35.5');
            // into the other arm's field picks it
            cy.get('#pullRight').click().type('33');
            cy.get('#pullArm-right').should('be.checked');
            cy.get('#pullArm-left').check({ force: true });
            cy.get('#pullArm-right').should('not.be.checked');
            cy.get('#pullArm-right').check({ force: true });
            cy.get('#pullMode-manual').check({ force: true });
            cy.get('#pullLeft').should('not.be.visible');
            cy.get('#gaugeSwitch').should('not.be.visible');
            cy.get('#pullHang').type('82');
            cy.get('#savePull').click();
            cy.window().then((win) => {
                let log = JSON.parse(win.localStorage.getItem('maxPullLog'));
                expect(log).to.have.length(2);
                expect(log[1]).to.include({ date: '2026-09-13', left: 35.5, right: 33, hang: 82 });
                expect(log[1]).not.to.have.property('edge');
                expect(win.localStorage.getItem('maxPullMode')).to.equal('manual');
            });
            // saved, it is back to the start
            cy.get('#primaryButton').should('be.visible');
            cy.get('#pullLeft').should('not.be.visible');
            cy.window().then((win) => expect(win.localStorage.getItem('maxPullCurrent')).to.equal(null));
            // the same day again replaces it, not a second reading
            cy.get('#primaryButton').click();
            cy.get('#pullHang').should('have.value', '82');
            cy.get('#pullMode-loadcell').check({ force: true });
            cy.get('#pullArm-left').check({ force: true });
            cy.get('#pullLeft').clear().type('36');
            cy.get('#savePull').click();
            cy.window().then((win) => {
                let log = JSON.parse(win.localStorage.getItem('maxPullLog'));
                expect(log).to.have.length(2);
                expect(log[1].left).to.equal(36);
            });
            // three bars a day, the hang on its own axis
            cy.get('#pullHistory .chart .column').should('have.length', 2);
            cy.get('#pullHistory .bar.pull-left').should('have.length', 2);
            cy.get('#pullHistory .bar.pull-right').should('have.length', 2);
            cy.get('#pullHistory .bar.pull-hang').should('have.length', 2);
            cy.get('#pullHistory .tick-right').should('exist');
            // each bar's figure over it
            cy.get('#pullHistory .count').should('contain', '82').and('contain', '36');
            cy.get('#chartEdges').should('not.be.visible');
            // another day shows what it has
            cy.get('#primaryButton').click();
            cy.get('#pullDate').type('2026-09-01').trigger('change');
            cy.get('#pullLeft').should('have.value', '30');
            cy.get('nav .icon-info').click();
            cy.get('#log').should('contain', 'L 36 kg').and('contain', 'max hang 82 kg');
            cy.get('#log .rating-face').should('not.exist');
        });

        it('keeps a reading for each edge, and charts one edge at a time', () => {
            cy.visit(maxPullUrl, { onBeforeLoad: (win) => win.localStorage.setItem('maxPullLog', JSON.stringify([
                { id: 1, date: '2026-09-01', edge: 20, left: 30 },
                { id: 2, date: '2026-09-02', left: 29 }])) });
            cy.get('#primaryButton').click();
            cy.get('#pullEdge').type('15').trigger('change');
            cy.get('#pullLeft').type('25');
            cy.get('#savePull').click();
            cy.tick(1000);   // a new id
            cy.get('#primaryButton').click();
            cy.get('#pullEdge').clear().type('20').trigger('change');
            // unsaved, so the boxes keep it
            cy.get('#pullLeft').clear().type('31');
            cy.get('#savePull').click();
            cy.window().then((win) => {
                let log = JSON.parse(win.localStorage.getItem('maxPullLog'));
                expect(log).to.have.length(4);
                expect(log.find((entry) => entry.edge === 15)).to.include({ date: '2026-09-13', left: 25 });
                expect(log.filter((entry) => entry.edge === 20).map((entry) => entry.left)).to.deep.equal([30, 31]);
                expect(win.localStorage.getItem('maxPullEdge')).to.equal('20');
            });
            // a saved edge shows its own readings
            cy.get('#primaryButton').click();
            cy.get('#pullEdge').clear().type('15').trigger('change');
            cy.get('#pullLeft').should('have.value', '25');
            cy.get('#discard').click();
            cy.get('#chartEdges label').then((labels) => expect([...labels].map((label) => label.innerText)).to.deep.equal(['No edge', '15mm', '20mm']));
            cy.get('#chartEdge-20').should('be.checked');
            cy.get('#pullHistory .bar.pull-left').should('have.length', 2);
            // no hang logged, so no axis for it
            cy.get('#pullHistory .tick-right').should('not.exist');
            cy.get('#chartEdge-15').check({ force: true });
            cy.get('#pullHistory .bar.pull-left').should('have.length', 1);
            cy.get('#chartEdge-none').check({ force: true });
            cy.get('#pullHistory .bar.pull-left').should('have.length', 1);
            cy.get('nav .icon-info').click();
            cy.get('#log').should('contain', '15mm edge');
        });

        it('discards what is not saved, once it is sure, back to the start', () => {
            cy.visit(maxPullUrl, { onBeforeLoad: (win) => win.localStorage.setItem('maxPullLog', JSON.stringify([{ id: 1, date: '2026-09-13', left: 30 }])) });
            cy.get('#primaryButton').click();
            cy.get('#pullLeft').should('have.value', '30').clear().type('40');
            // a reload picks the session back up
            cy.reload();
            cy.get('#pullLeft').should('be.visible').and('have.value', '40');
            cy.get('#discard').click().should('contain', 'SURE?');
            cy.get('#pullLeft').should('have.value', '40');
            cy.get('#discard').click();
            cy.get('#primaryButton').should('be.visible');
            cy.get('#discard').should('not.be.visible');
            cy.window().then((win) => {
                expect(JSON.parse(win.localStorage.getItem('maxPullLog'))[0].left).to.equal(30);
                expect(win.localStorage.getItem('maxPullCurrent')).to.equal(null);
            });
            cy.get('#primaryButton').click();
            cy.get('#pullLeft').should('have.value', '30');
            // nothing changed, so no SURE?
            cy.get('#discard').click();
            cy.get('#primaryButton').should('be.visible');
        });

        it('reopens a day from the log, its edge and day moving it', () => {
            cy.visit(maxPullUrl, { onBeforeLoad: (win) => win.localStorage.setItem('maxPullLog', JSON.stringify([
                { id: 1, date: '2026-09-01', left: 30, right: 28 },
                { id: 2, date: '2026-09-02', edge: 20, hang: 70 }])) });
            cy.get('nav .icon-info').click();
            openLogEntry('1');
            cy.get('#pullLeft').should('be.visible').and('have.value', '30');
            cy.get('#pullRight').should('have.value', '28');
            cy.get('#savePull').should('contain', 'FINISH & SAVE');
            cy.get('#discard').should('contain', 'CANCEL EDIT');
            cy.get('#pullEdge').clear().type('15').trigger('change');
            cy.get('#pullLeft').should('have.value', '30');
            cy.get('#savePull').click();
            cy.get('#primaryButton').should('be.visible');
            cy.window().then((win) => {
                let log = JSON.parse(win.localStorage.getItem('maxPullLog'));
                expect(log).to.have.length(2);
                expect(log[0]).to.include({ id: 1, date: '2026-09-01', edge: 15, left: 30, right: 28 });
            });
            // a hang alone reopens on Manual; moved onto a day that has its own, the two are one
            cy.get('nav .icon-info').click();
            openLogEntry('2');
            cy.get('#pullMode-manual').should('be.checked');
            cy.get('#pullHang').should('have.value', '70');
            cy.get('#pullDate').type('2026-09-01').trigger('change');
            cy.get('#pullEdge').clear().type('15').trigger('change');
            cy.get('#pullHang').should('have.value', '70');
            cy.get('#savePull').click();
            cy.window().then((win) => {
                let log = JSON.parse(win.localStorage.getItem('maxPullLog'));
                expect(log).to.have.length(1);
                expect(log[0]).to.include({ id: 2, date: '2026-09-01', edge: 15, left: 30, right: 28, hang: 70 });
            });
            // cancelled, nothing moves
            cy.get('nav .icon-info').click();
            openLogEntry('2');
            cy.get('#pullEdge').clear().type('25').trigger('change');
            cy.get('#discard').click().should('contain', 'SURE?');
            cy.get('#discard').click();
            cy.get('#primaryButton').should('be.visible');
            cy.get('#discard').should('contain', 'DISCARD');
            cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('maxPullLog'))[0].edge).to.equal(15));
        });

        it('reads the arm picked off a Progressor, its best filling the box', () => {
            cy.visit(maxPullUrl, { onBeforeLoad: fakeProgressor });
            cy.get('#primaryButton').click();
            cy.get('#gauge').should('not.be.visible');
            cy.get('#gaugeSwitch').check({ force: true });
            cy.get('#gaugeStatusText').should('have.text', 'Tindeq connected');
            cy.get('#gauge').should('be.visible');
            cy.window().then((win) => { win.sendKg(20); win.sendKg(41.26); win.sendKg(12); });
            cy.tick(50);
            cy.get('#pullLeft').should('have.value', '41.3');
            cy.get('#gaugePeak').should('have.text', '41.3');
            cy.get('#gaugeNow').should('have.text', '12.0');
            cy.get('#gaugeTrace polyline.gauge-line').should('exist');
            cy.get('#pullArm-right').check({ force: true });
            cy.window().then((win) => win.sendKg(38));
            cy.get('#pullRight').should('have.value', '38');
            cy.get('#pullLeft').should('have.value', '41.3');
            cy.window().then((win) => expect(win.localStorage.getItem('maxPullArm')).to.equal('right'));
            cy.get('#gaugeSwitch').uncheck({ force: true });
            cy.get('#gauge').should('not.be.visible');
        });

        it('zeroes the Progressor stopped, then reads on', () => {
            cy.visit(maxPullUrl, { onBeforeLoad: fakeProgressor });
            cy.get('#primaryButton').click();
            cy.get('#gaugeSwitch').check({ force: true });
            cy.get('#gaugeStatusText').should('have.text', 'Tindeq connected');
            cy.window().then((win) => {
                win.sendKg(30);
                win.written = [];
            });
            cy.get('#gauge button').click();
            // stop, tare, start
            cy.window().its('written').should('deep.equal', [102, 100, 101]);
            cy.get('#gaugePeak').should('have.text', '0.0');
            cy.window().then((win) => win.sendKg(32));
            cy.get('#pullLeft').should('have.value', '32');
        });

        it('fills a box cleared, or another edge, below the most pulled', () => {
            cy.visit(maxPullUrl, { onBeforeLoad: fakeProgressor });
            cy.get('#primaryButton').click();
            cy.get('#gaugeSwitch').check({ force: true });
            cy.get('#gaugeStatusText').should('have.text', 'Tindeq connected');
            cy.window().then((win) => win.sendKg(60));
            cy.get('#pullLeft').should('have.value', '60').clear();
            cy.window().then((win) => win.sendKg(45));
            cy.get('#pullLeft').should('have.value', '45');
            cy.tick(50);
            cy.get('#gaugePeak').should('have.text', '60.0');
        });

        it('hides the Tindeq Arcade until "tindeq" is typed, unless it has been played', () => {
            cy.visit(appUrl + '/training/');
            cy.get('.apps a[href="/training/gaps/"]').should('not.exist');
            cy.get('nav .icon-cog').click();
            cy.get('#hiddenApp').type('Tindeq');
            cy.get('.apps li').last().find('a').should('have.attr', 'href', '/training/gaps/').and('contain', 'Tindeq Arcade');
            cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('trainingHiddenApps'))).to.deep.equal(['tindeq']));
            cy.visit(appUrl + '/training/', { onBeforeLoad: (win) => {
                win.localStorage.clear();
                win.localStorage.setItem('gapsLog', JSON.stringify([{ id: 1, date: '2026-10-01', score: 100, input: 'tap' }]));
            } });
            cy.get('.apps a[href="/training/gaps/"]').should('contain', 'Tindeq Arcade');
        });

        it('is hidden until "maxpull" is typed under the Apps page cog', () => {
            cy.visit(appUrl + '/training/');
            cy.get('.apps a[href="/training/maxpull/"]').should('not.exist');
            cy.get('nav .icon-cog').click();
            cy.get('#hiddenApp').type('Max Pull');
            cy.get('.apps li').last().find('a').should('have.attr', 'href', '/training/maxpull/').and('contain', 'Max Pull').and('contain', 'Track your max pull per arm');
            cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('trainingHiddenApps'))).to.deep.equal(['maxpull']));
            cy.request(maxPullUrl).its('body').should('contain', 'noindex');
        });

        describe('Benchmark', function () {
            const pulls = (log) => (win) => win.localStorage.setItem('maxPullLog', JSON.stringify(log));
            const asStudy = { edge: 23, grip: 'half-crimp' };

            it('gives a rough guide under the chart from the stronger hand, its extended grades starred, and hides in a session', () => {
                cy.visit(maxPullUrl, { onBeforeLoad: pulls([
                    Object.assign({ id: 1, date: '2026-09-01', left: 40, right: 40, bodyWeight: 80 }, asStudy),
                    Object.assign({ id: 2, date: '2026-09-10', left: 51.7, right: 50.7, bodyWeight: 74 }, asStudy)
                ]) });
                cy.get('#benchmark h2').should('have.length', 1).and('have.text', 'Rough guide benchmarks');
                cy.get('#guideSummary').should('be.empty');
                cy.get('#guideChart .range-row').then((rows) => expect([...rows].map((row) => row.querySelector('.range-name').textContent))
                    .to.deep.equal(['5c*', '6a*', '6b*', '6c', '7a', '7b', '7c', '8a', '8b*', '8c*']));
                cy.get('#guideChart .range-row.extended').should('have.length', 5);
                cy.get('#guideChart .range-you').should('contain', '70%').and('contain', '51.7 kg');
                cy.get('#guideTable tbody tr').should('have.length', 10).eq(4).should('contain', '71%').and('contain', '56–86%').and('contain', '53 kg');
                cy.get('#guideLegend .legend-item').then((items) => expect([...items].map((i) => i.textContent.trim())).to.deep.equal(['Typical range', 'Expected']));
                cy.get('.bench-credit').should('not.exist');
                // the two links one line, centred together
                cy.get('.bench-links .link-button').should((links) => {
                    const [table, about] = [...links].map((link) => link.getBoundingClientRect());
                    const box = links[0].parentElement.getBoundingClientRect();
                    expect(Math.abs(table.top - about.top)).to.be.below(2);
                    expect(Math.abs((table.left - box.left) - (box.right - about.right))).to.be.below(2);
                });
                cy.get('#guideTable').should('not.be.visible');
                cy.get('#guideTableButton').click().should('have.attr', 'aria-expanded', 'true');
                cy.get('#guideTable').should('be.visible');
                cy.get('#guideTableButton').click();
                cy.get('#guideTable').should('not.be.visible');
                cy.contains('#benchmark .link-button', 'About this data').click();
                cy.get('#about').should('have.class', 'open');
                cy.get('#aboutMaxPull').should('have.attr', 'open');
                cy.get('nav .icon-info').click();
                cy.get('#primaryButton').click();
                cy.get('#benchmark').should('not.be.visible');
            });

            it('asks for body weight under the cog, never guessing one', () => {
                cy.visit(maxPullUrl, { onBeforeLoad: pulls([
                    { id: 1, date: '2026-09-01', left: 40, right: 41 }
                ]) });
                cy.get('#guideChart .range-row').should('have.length', 10);
                cy.get('#guideChart .range-you').should('not.exist');
                cy.get('#guideSummary .link-button').should('have.text', 'Add your body weight').click();
                cy.get('#settings').should('have.class', 'open');
                cy.get('#benchWeight').should('be.focused').type('82').blur();
                cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('bioWeights'))[0]).to.include({ date: '2026-09-13', kg: 82 }));
                cy.get('nav .icon-cog').click();
                cy.get('#guideSummary').should('be.empty');
                cy.get('#guideChart .range-you').should('contain', '50%');
                cy.get('#guideTable thead').should('contain', 'At 82 kg');
            });

            it('starts the test from the info panel on 23 mm', () => {
                cy.visit(maxPullUrl);
                cy.get('nav .icon-info').click();
                cy.contains('#about summary', 'About these figures').should('not.exist');
                cy.get('#about a[href="https://doi.org/10.1080/02640414.2024.2449316"]').should('contain', 'Berta et al. (2025)');
                cy.contains('#about summary', 'How the rough guide is calculated').should('exist');
                cy.contains('#about summary', 'How to do the test').click();
                cy.contains('#about button', 'START TEST').click();
                cy.get('#about').should('not.have.class', 'open');
                cy.get('#benchmark').should('not.be.visible');
                cy.get('#pullEdge').should('have.value', '23');
                cy.get('#pullPosition').should('not.exist');
                cy.get('label[for="pullMode-manual"]').should('have.text', '2 arms');
                cy.get('label[for="pullMode-loadcell"]').should('have.text', '1 arm');
                cy.get('#pullLeft').should('be.visible');
                // edge just above grip, grip open or a crimp, and no measurement: a reading is its peak
                cy.get('.pull-edge + .pull-how #pullGrip').should('exist');
                cy.get('#pullGrip option').then((options) => expect([...options].map((o) => o.textContent)).to.deep.equal(['Not recorded', 'Half crimp', 'Open', 'Full crimp']));
                cy.get('#pullMeasure').should('not.exist');
            });

            it('saves a title, note and rating with the day, as every app does, and opens them again to edit', () => {
                cy.visit(maxPullUrl);
                cy.get('#endingDiv').should('not.be.visible');
                cy.get('#primaryButton').click();
                cy.get('#sessionComment').should('be.visible').and('have.attr', 'placeholder', 'Anything worth remembering?');
                cy.get('#saveSession').should('not.be.visible');
                cy.get('#pullLeft').type('50');
                cy.get('#sessionTitle').type('Beastmaker');
                cy.get('#sessionComment').type('  20mm, open  ');
                cy.get('#rate4').click();
                cy.reload();
                cy.get('#sessionComment').should('have.value', '20mm, open');
                cy.get('#rate4').should('have.attr', 'aria-pressed', 'true');
                cy.get('#savePull').click();
                cy.window().then((win) => {
                    const entry = JSON.parse(win.localStorage.getItem('maxPullLog'))[0];
                    expect([entry.title, entry.comment, entry.rating]).to.deep.equal(['Beastmaker', '20mm, open', 4]);
                });
                cy.get('#endingDiv').should('not.be.visible');
                cy.get('#primaryButton').click();
                cy.get('#sessionTitle').should('have.value', 'Beastmaker');
                cy.get('#sessionComment').should('have.value', '20mm, open');
                cy.get('#rate4').should('have.attr', 'aria-pressed', 'true');
            });

            it('shows a three-finger drag saved before as open', () => {
                cy.visit(maxPullUrl, { onBeforeLoad: pulls([{ id: 1, date: '2026-09-13', left: 50, grip: 'drag' }]) });
                cy.get('#primaryButton').click();
                cy.get('#pullGrip').should('have.value', 'open');
            });
        });
    });

    describe('Bio', function () {
        const injury = (more) => Object.assign({ id: 6, date: '2026-09-01', name: 'Finger', healed: false, updated: 1 }, more);
        const bio = (key) => cy.window().then((win) => JSON.parse(win.localStorage.getItem(key)) || []);
        const seed = (items) => ({ onBeforeLoad(win) {
            Object.keys(items).forEach((key) => win.localStorage.setItem(key, JSON.stringify(items[key])));
        } });

        it('sits on the Profile page above the grades, the backup under the goals switch', () => {
            cy.visit(appUrl + '/training/profile/', seed({ bioInjuries: [injury(), injury({ id: 7, healed: true })] }));
            cy.get('#bioCard').should('be.visible');
            cy.get('#account > section').then((cards) => {
                const at = (selector) => [...cards].findIndex((card) => card.matches(selector) || card.querySelector(selector));
                const order = ['#accountLogin', '#bioCard', '#gradesDetails', '#goalsOn', '#backupDetails', '#ukcDetails'].map(at);
                expect(order).to.deep.equal([...order].sort((a, b) => a - b)).and.not.to.include(-1);
            });
            cy.get('#bioSync').should('not.be.checked');
            cy.get('#bioWeightLink').should('not.be.visible');
            cy.get('#bioDetails summary').click();
            cy.get('#bioInjuriesLink').should('have.text', '1 active');
            cy.get('#bioWeightLink').should('have.text', 'Add').click();
            cy.location('pathname').should('eq', '/training/weight/');
        });

        it('logs a weight a day, replaces and deletes it, and charts the last 50', () => {
            const weights = Array.from({ length: 60 }, (_, n) => ({ id: n + 1, kg: 70 + n / 10, updated: 1,
                date: new Date(Date.UTC(2026, 5, 1 + n)).toISOString().slice(0, 10) }));
            cy.visit(appUrl + '/training/weight/', seed({ bioWeights: weights }));
            cy.get('#weightChart .dot').should('have.length', 50);
            // 71 to 75.9 kg, 10 kg clear either side
            cy.get('#weightChart .tick').then((ticks) => expect([...ticks].map((tick) => tick.textContent)).to.deep.equal(['60', '70', '80', '90']));
            cy.get('#weightLog li').should('have.length', 60);
            cy.get('#weightDate').should('have.value', '2026-09-13');
            cy.get('#weightKg').type('74.2{enter}');
            cy.get('#weightLog li').should('have.length', 61).first().should('contain', '13 Sep 2026').and('contain', '74.2 kg');
            cy.get('#weightKg').type('73.9');
            cy.contains('button', 'ADD WEIGHT').click();
            cy.get('#weightLog li').should('have.length', 61).first().should('contain', '73.9 kg');
            cy.get('#weightLog button').first().click(); cy.tick(50);
            cy.contains('.toast button', 'DELETE').click();
            cy.get('#weightLog li').should('have.length', 60);
        });

        it('adds an injury, asks for its pain at the finish, and shows it on the log and the injury', () => {
            cy.visit(appUrl + '/training/injuries/');
            cy.get('#injuryName').type('My <b>knee</b>');
            cy.get('#injuryDetail').type('A2 pulley');
            cy.get('#injuryStarted').type('2026-09-05');
            cy.contains('button', 'ADD INJURY').click();
            cy.get('.injury').should('have.length', 1).find('input[type=text]').first().should('have.value', 'My <b>knee</b>');
            cy.get('.injury .chart').should('not.exist');

            cy.visit(appUrl + '/training/boulder/', seed({ boulderCurrent: { id: 77, date: '2026-09-13', climbs: ['V2'], rating: 4, title: 'Ok', comment: '' } }));
            cy.get('#finishButton').click();
            // asked for though the rest is filled in, and the fields folded away
            cy.get('#sessionTitle').should('not.be.visible');
            cy.get('body').then((body) => { if (body.find('#finishSummary[data-step]').length) { cy.get('#summaryNext').click(); } });
            cy.get('#summaryInjuries .pain-option').should('have.length', 11).and('be.visible');
            cy.get('#summaryInjuries small').should('have.text', 'A2 pulley');
            // the bar on the title's line
            cy.get('#summaryInjuries .pain-row').should((row) => {
                const [title, bar] = [...row[0].children].map((part) => part.getBoundingClientRect());
                expect(bar.left).to.be.at.least(title.right);
                expect(bar.top).to.be.below(title.bottom);
            });
            bio('bioScores').should('have.length', 0);   // never guessed
            cy.get('#summaryInjuries [data-score="0"]').click().should('have.attr', 'aria-pressed', 'true');
            bio('bioScores').then((scores) => expect(scores[0]).to.include({ session: 77, key: 'boulderLog', score: 0 }));
            // slid along
            cy.get('#summaryInjuries [data-score="0"]').trigger('pointerdown', { bubbles: true });
            cy.get('#summaryInjuries [data-score="4"]').then((el) => {
                const box = el[0].getBoundingClientRect();
                cy.document().trigger('pointermove', { clientX: box.left + box.width / 2, clientY: box.top + 5 });
            });
            cy.document().trigger('pointerup');
            cy.get('#summaryInjuries [data-score="4"]').should('have.class', 'active');
            cy.get('#saveSession').click();
            cy.get('#log .log-summary').first().should('contain', 'My <b>knee</b> 4/10');
            cy.window().then((win) => expect(win.localStorage.getItem('boulderLog')).not.to.contain('knee').and.not.to.contain('injury'));

            cy.visit(appUrl + '/training/progress/');
            cy.get('#allLogs .log-summary').first().should('contain', 'My <b>knee</b> 4/10');
            cy.visit(appUrl + '/training/injuries/');
            cy.get('.injury .dot').should('have.length', 1);
            cy.get('.injury input[type=checkbox]').check({ force: true });
            cy.visit(appUrl + '/training/boulder/');
            cy.get('#injuryScores').should('be.empty');
        });

        it('keeps a score through a reload, and drops it with its session', () => {
            cy.visit(appUrl + '/training/trad/', seed({ bioInjuries: [injury()], tradLog: [{ id: 3, date: '2026-09-12', climbs: [], sport: ['6a'] }],
                bioScores: [{ id: 'tradLog-3-6', date: '2026-09-12', key: 'tradLog', session: 3, injury: 6, score: 5, updated: 1 }] }));
            cy.window().then((win) => win.editSession(3));
            cy.get('#injuryScores [data-score="5"]').should('have.class', 'active').then(() => cy.window().then((win) =>
                win.document.querySelector('#injuryScores [data-score="8"]').click()));
            cy.reload();
            cy.get('#injuryScores [data-score="8"]').should('have.class', 'active');
            cy.window().then((win) => { win.removeLog(3); });
            bio('bioScores').should('have.length', 0);
        });

        // the apps with no summary, by their own way to the save panel
        ['rings', 'nohangs', 'tabata', 'loft', 'endurance', 'timer', 'gilford', 'dansloft', 'maxpull', 'tracker', 'gaps'].concat(Cypress.env('entorns') ? 'entorns' : []).forEach((app) => {
            it(`has a place to score an injury in ${app}`, () => {
                cy.visit(appUrl + `/training/${app}/`, seed({ bioInjuries: [injury(), injury({ id: 7, name: 'Knee', healed: true })] }));
                cy.get('#injuryScores .pain-row').should('have.length', 1).and('contain', 'Finger');
            });
        });

        it('saves a workout\'s score with its session', () => {
            cy.visit(appUrl + '/training/tabata/', seed({ bioInjuries: [injury()] }));
            cy.window().then((win) => win.finishSession());
            cy.get('#injuryScores').should('be.visible').find('[data-score="7"]').click();
            cy.get('#saveSession').click();
            bio('bioScores').then((scores) => expect(scores[0]).to.include({ key: 'tabataLog', injury: 6, score: 7 }));
            cy.get('#injuryScores .active').should('not.exist');
        });

        it('shares its weight with Max Pull, taking in the one kept there', () => {
            cy.visit(appUrl + '/training/maxpull/', { onBeforeLoad(win) { win.localStorage.setItem('maxPullBodyWeight', '70.5'); } });
            cy.window().then((win) => expect(win.localStorage.getItem('maxPullBodyWeight')).to.equal(null));
            cy.get('#primaryButton').click();
            cy.get('#pullWeight').should('have.value', '70.5').clear().type('71');
            cy.get('#pullHang').then((el) => { el[0].value = '100'; });
            cy.get('#savePull').click({ force: true });
            bio('bioWeights').then((weights) => {
                expect(weights).to.have.length(1);
                expect(weights[0]).to.include({ date: '2026-09-13', kg: 71 });
            });
            bio('maxPullLog').then((log) => expect(log[0]).to.include({ hang: 100 }).and.not.to.have.property('bodyWeight'));
        });

        it('goes in a backup file, without the sync switch', () => {
            cy.visit(appUrl + '/training/profile/', seed({ bioWeights: [{ id: 5, date: '2026-09-10', kg: 71.5, updated: 1 }], bioSync: { on: true, at: 1 } }));
            cy.contains('#account button', 'SAVE').click();
            cy.readFile('cypress/downloads/training-backup-2026-09-13.json').should((backup) => {
                expect(backup.logs.bioWeights).to.have.length(1);
                expect(backup).not.to.have.property('bioSync');
            });
        });
    });

    describe('Goals', function () {
        // Sunday 13 Sep: 12 of September's 30 days gone
        const logs = {
            boulderLog: [{ id: 1, date: '2026-09-10', climbs: ['V2', 'V4', 'f6B+'], minutes: 90 },
                         { id: 2, date: '2026-09-05', climbs: ['V6'], minutes: 60 },
                         { id: 6, date: '2026-08-20', climbs: ['V3'], minutes: 60 }],
            noHangsLog: [{ id: 3, date: '2026-09-12' }],
            gapsLog: [{ id: 4, date: '2026-09-12', input: 'tindeq', time: 600 }],
            maxPullLog: [{ id: 5, date: '2026-09-12', left: 40 }]
        };

        function visitGoals(more) {
            cy.visit(appUrl + '/training/goals/', { onBeforeLoad: (win) => {
                Object.keys(logs).forEach((key) => win.localStorage.setItem(key, JSON.stringify(logs[key])));
                if (more) { more(win); }
            } });
        }

        function setGoal(type, amount, more) {
            cy.contains('button', 'SET A GOAL').click();
            cy.get('#goalType').select(type);
            cy.get('#goalAmount').type(String(amount));
            if (more) { more(); }
            cy.contains('button', 'SET GOAL').click();
        }

        it('is on by default, and switched off and on on the Profile page, which takes it out of the bottom nav and back', () => {
            cy.visit(appUrl + '/training/rings/');
            cy.get('.bottom-nav .bottom-nav-item').should('have.length', 5).eq(2).should('contain', 'Goals');
            openProfile();
            cy.get('#goalsOn').should('be.checked').uncheck({ force: true });
            cy.get('.bottom-nav .bottom-nav-item').should('have.length', 4).and('not.contain', 'Goals');
            cy.window().then((win) => expect(win.localStorage.getItem('trainingGoalsOn')).to.equal('off'));
            cy.get('#goalsOn').check({ force: true });
            cy.get('.bottom-nav .bottom-nav-item').should('have.length', 5);
            cy.get('.bottom-nav .bottom-nav-item').eq(2).should('contain', 'Goals').and('have.class', 'entering').and('have.attr', 'href', '/training/goals/');
            cy.window().then((win) => expect(win.localStorage.getItem('trainingGoalsOn')).to.equal('on'));
            cy.get('#goalsOn').uncheck({ force: true });
            cy.get('.bottom-nav .goals-item').should('have.class', 'leaving');
            cy.get('.bottom-nav .bottom-nav-item').should('have.length', 4);
            cy.get('#goalsOn').check({ force: true });
            cy.get('.bottom-nav .bottom-nav-item').eq(2).click();
            cy.location('pathname').should('eq', '/training/goals/');
            cy.get('.bottom-nav .bottom-nav-item').eq(2).should('have.class', 'current').and('contain', 'Goals');
            openProfile();
            cy.get('#goalsOn').uncheck({ force: true });
            cy.get('.bottom-nav .goals-item').should('have.class', 'leaving');
            cy.get('.bottom-nav .bottom-nav-item').should('have.length', 4).and('not.contain', 'Goals');
        });

        it('counts trad climbs at a grade, and falls at a grade, of one kind or any', () => {
            visitGoals((win) => {
                win.localStorage.setItem('tradLog', JSON.stringify([{ id: 7, date: '2026-09-08', climbs: ['VS', 'E1', 'HVS'], falls: { E1: 2 } }]));
                win.localStorage.setItem('boulderLog', JSON.stringify([{ id: 1, date: '2026-09-10', climbs: ['V2', 'V4'], falls: { V4: 3, V2: 1 } }]));
            });
            setGoal('climbs', 2, () => {
                cy.get('#goalKind-trad').check({ force: true });
                cy.get('#goalGrade').select('HVS');
            });
            cy.get('.goal').eq(0).should('contain', '2 trad climbs ≥ HVS').and('have.class', 'met');
            setGoal('falls', 4, () => {
                cy.get('#goalAppsField').should('not.be.visible');
                cy.get('#goalClimbFields').should('be.visible');
            });
            cy.get('.goal').eq(1).should('contain', '4 falls').find('.goal-done').should('have.text', '✓ Met +50%');   // 6 in all
            setGoal('falls', 3, () => {
                cy.get('#goalKind-boulder').check({ force: true });
                cy.get('#goalGrade').select('V4');
            });
            cy.get('.goal').eq(2).should('contain', '3 falls on boulders ≥ V4').and('have.class', 'met');
            setGoal('falls', 4, () => {
                cy.get('#goalKind-trad').check({ force: true });
                cy.get('#goalGrade').select('E1');
            });
            cy.get('.goal').eq(3).should('contain', '4 falls on trad ≥ E1').and('contain', '2 / 4');
        });

        it('says how each goal is going against the days gone, leaving out both Tindeq apps', () => {
            visitGoals();
            cy.get('#goalMonth').should('have.text', 'Sep 26');
            // back one month
            cy.get('#goalMonthBefore').should('have.text', 'Aug 26');
            setGoal('sessions', 5);
            cy.get('.goal').eq(0).should('contain', '5 sessions').and('contain', '3 / 5').and('have.attr', 'data-pace', 'on').find('.goal-bar').should('have.attr', 'aria-valuetext', '3 / 5, On Track');
            setGoal('sessions', 10);
            cy.get('.goal').eq(1).should('have.attr', 'data-pace', 'behind').find('.goal-bar').should('have.attr', 'aria-valuetext', '3 / 10, A Bit Behind');
            setGoal('sessions', 20);
            cy.get('.goal').eq(2).should('have.attr', 'data-pace', 'far').find('.goal-bar').should('have.attr', 'aria-valuetext', '3 / 20, Very Behind');
            setGoal('hours', 2.2);   // to the half hour
            cy.get('.goal').eq(3).should('contain', '2 hours').and('have.class', 'met').and('contain', 'Met');
            // only the gym counting
            setGoal('sessions', 1, () => cy.contains('.goal-check', 'Gym Session').find('input').check());
            cy.get('.goal').eq(4).should('contain', 'Gym Session').and('have.class', 'met');
            setGoal('climbs', 3, () => {
                cy.get('#goalAppsField').should('not.be.visible');
                cy.get('#goalKind-boulder').check({ force: true });
                cy.get('#goalGrade').select('V4');
            });
            cy.get('.goal').eq(5).should('contain', '3 boulders ≥ V4').and('have.class', 'met');
            cy.get('.goal').eq(5).find('.icon-wrench').click(); cy.get('#removeGoalButton').should('be.visible').click();
            cy.tick(100);
            cy.get('.toast.danger .toast-confirm').should('have.text', 'REMOVE').click();
            cy.get('.goal').should('have.length', 5);
            // the wrench changes a goal in place
            cy.get('.goal').eq(4).find('.icon-wrench').click();
            cy.get('#goalAmount').should('have.value', '1');
            cy.contains('.goal-check', 'Gym Session').find('input').should('be.checked');
            cy.get('#goalAmount').clear().type('4');
            cy.contains('button', 'SAVE CHANGES').click();
            cy.get('.goal').should('have.length', 5).eq(4).should('contain', '4 sessions').and('contain', '2 / 4');
            cy.window().then((win) => expect(Object.keys(JSON.parse(win.localStorage.getItem('trainingGoals')))).to.deep.equal(['2026-09']));
            // with no goals before this month, back only one
            cy.get('#goalBack').click();
            cy.get('#goalMonth').should('have.text', 'Aug 26');
            cy.get('#goalBack').should('not.be.visible');
        });

        const twoMonths = JSON.stringify({
            '2026-08': [{ id: 1, type: 'sessions', amount: 2 }],
            '2026-09': [{ id: 2, type: 'sessions', amount: 6 }, { id: 3, type: 'climbs', amount: 50 }] });

        it('leaves a month without its own goals empty, and any month can be changed', () => {
            visitGoals((win) => win.localStorage.setItem('trainingGoals', twoMonths));
            cy.get('#goalsCopy').should('not.be.checked');
            cy.get('#copyGoalsLine').should('not.be.visible');
            cy.get('#goalOn').click();
            cy.get('#goalMonth').should('have.text', 'Oct 26');
            cy.get('.goal').should('have.length', 0);
            // a month ahead with none can copy the one before
            cy.contains('#copyGoalsLine .link-button', 'Copy from last month').click();
            cy.get('.goal').should('have.length', 2);
            cy.get('#copyGoalsLine').should('not.be.visible');
            cy.get('#goalOn').click();
            cy.get('#goalMonth').should('have.text', 'Nov 26');
            cy.get('#copyGoalsLine').should('be.visible');
            cy.get('#goalOn').click();
            cy.get('#goalMonth').should('have.text', 'Dec 26');
            cy.get('#copyGoalsLine').should('not.be.visible');
            cy.get('#goalBack').click();
            cy.get('#goalBack').click();
            // a month gone, no pace but still to change
            cy.get('#goalBack').click();
            cy.get('#goalBack').click();
            cy.get('#goalMonth').should('have.text', 'Aug 26');
            cy.get('#goalBack').should('not.be.visible');
            cy.get('.goal').should('have.length', 1).and('contain', '1 / 2').and('not.have.attr', 'data-pace');
            setGoal('sessions', 1);
            cy.get('.goal').should('have.length', 2).eq(1).should('have.class', 'met');
            cy.get('.goal').eq(0).find('.icon-wrench').click(); cy.get('#removeGoalButton').should('be.visible').click();
            cy.tick(100);
            cy.get('.toast.danger .toast-confirm').click();
            cy.get('.goal').should('have.length', 1);
            // deleting only from editing, and the form's cancel
            cy.get('.goal .icon-trash').should('not.exist');
            cy.contains('button', 'SET A GOAL').click();
            cy.get('#removeGoalButton').should('not.be.visible');
            cy.get('#goalForm').contains('.link-button', 'Cancel').click();
            cy.get('#goalForm').should('not.be.visible');
            // copying forwards from the cog
            cy.get('nav .icon-cog').click();
            cy.get('#goalsCopy').check({ force: true });
            cy.get('nav .icon-cog').click();
            cy.get('#goalOn').click();
            cy.get('#goalOn').click();
            cy.get('#goalMonth').should('have.text', 'Oct 26');
            cy.get('.goal').should('have.length', 2);
            cy.window().then((win) => expect(win.localStorage.getItem('trainingGoalsCopy')).to.equal('on'));
        });

        it('copies a month forward until changed, with copying forwards on, and goes three months on', () => {
            visitGoals((win) => {
                win.localStorage.setItem('trainingGoals', twoMonths);
                win.localStorage.setItem('trainingGoalsCopy', 'on');
            });
            cy.get('#goalOn').click();
            // Oct carries Sep's, nothing done yet and no pace
            cy.get('#goalMonth').should('have.text', 'Oct 26');
            cy.get('.goal').should('have.length', 2).and('not.have.attr', 'data-pace');
            cy.get('.goal').eq(0).should('contain', '0 / 6').and('not.have.class', 'none');
            cy.get('.goal').eq(1).find('.icon-wrench').click(); cy.get('#removeGoalButton').should('be.visible').click();
            cy.tick(100);
            cy.get('.toast.danger .toast-confirm').click();
            cy.get('.goal').should('have.length', 1);
            // Nov carries Oct's now, Sep keeps its own
            cy.get('#goalOn').click();
            cy.get('#goalMonth').should('have.text', 'Nov 26');
            cy.get('.goal').should('have.length', 1);
            cy.get('#goalOn').click();
            cy.get('#goalMonth').should('have.text', 'Dec 26');
            cy.get('#goalOn').should('not.be.visible');
            cy.window().then((win) => {
                let goals = JSON.parse(win.localStorage.getItem('trainingGoals'));
                expect(goals['2026-09']).to.have.length(2);
                expect(goals['2026-10']).to.have.length(1);
                expect(goals['2026-11']).to.equal(undefined);
            });
        });

        it('counts a custom count by hand from its plus, today\'s on top of yesterday\'s', () => {
            visitGoals((win) => {
                win.localStorage.setItem('trainingGoals', JSON.stringify({ '2026-08': [{ id: 5, type: 'count', amount: 500, name: 'pull ups' }] }));
                win.localStorage.setItem('trainingGoalsCopy', 'on');
                win.localStorage.setItem('trainingGoalCounts', JSON.stringify({ 5: { '2026-08-31': 40, '2026-09-01': 200, '2026-09-12': 31 } }));
            });
            cy.get('.goal').should('contain', '500 pull ups').and('contain', '231 / 500');
            cy.get('.goal .icon-plus').click();
            cy.get('#goalCount').should('be.visible');
            cy.get('#goalCountTitle').should('have.text', 'pull ups');
            cy.get('#goalCountValue').should('have.value', '231');
            cy.get('#goalCountYesterday').should('have.text', '231 yesterday');
            for (let i = 0; i < 14; i++) { cy.get('[data-action=stepGoalCount][data-step="1"]').click(); }
            cy.get('#goalCountValue').should('have.value', '245');
            cy.get('#goalCountYesterday').should('have.text', '231 yesterday');
            cy.get('[data-action=stepGoalCount][data-step="-1"]').click();
            cy.get('#goalCountValue').should('have.value', '244').clear().type('250').blur();
            cy.get('.goal').should('contain', '250 / 500');
            cy.window().then((win) => expect(JSON.parse(win.localStorage.getItem('trainingGoalCounts'))[5]['2026-09-13']).to.equal(19));
            cy.get('nav h1').click();
            cy.get('#goalCount').should('not.be.visible');
            cy.get('.goal .icon-plus').click();
            cy.contains('#goalCount button', 'DONE').click();
            cy.get('#goalCount').should('not.be.visible');
            // last month's has no plus
            cy.get('#goalBack').click();
            cy.get('.goal').should('contain', '40 / 500').find('.icon-plus').should('not.exist');
        });

        it('sets a custom count with a name', () => {
            visitGoals();
            setGoal('count', 100, () => {
                cy.get('#goalAppsField').should('not.be.visible');
                cy.get('#goalClimbFields').should('not.be.visible');
                cy.contains('button', 'SET GOAL').click();
                cy.get('#goalCountName').should('have.attr', 'aria-invalid', 'true').type('Push ups');
            });
            cy.get('.goal').should('contain', '100 Push ups').and('contain', '0 / 100').find('.icon-plus').should('be.visible');
        });

        it('turns weekly targets into this month\'s goals', () => {
            const targets = JSON.stringify([{ id: 1, type: 'sessions', amount: 2 }, { id: 2, type: 'hours', amount: 1.5 }]);
            cy.visit(appUrl + '/training/rings/', { onBeforeLoad: (win) => win.localStorage.setItem('trainingTargets', targets) });
            cy.get('.bottom-nav .bottom-nav-item').eq(2).should('contain', 'Goals').click();
            cy.get('.goal').eq(0).should('contain', '9 sessions');
            cy.get('.goal').eq(1).should('contain', '6.5 hours');
            cy.window().then((win) => {
                expect(win.localStorage.getItem('trainingTargets')).to.equal(null);
                expect(win.localStorage.getItem('trainingWeekStart')).to.equal(null);
                expect(Object.keys(JSON.parse(win.localStorage.getItem('trainingGoals')))).to.deep.equal(['2026-09']);
            });
        });
    });

    describe('Bouldering grades on the progress page', function () {
        it('charts boulders in V or Font, whichever they were logged in', () => {
            cy.visit(appUrl + '/training/progress/', { onBeforeLoad: (win) => win.localStorage.setItem('boulderLog', JSON.stringify([{ id: 1, date: '2026-09-10', climbs: ['V3', 'f6A+', 'f6B'] }])) });
            cy.get('#boulderChart').should('contain', 'V3').and('not.contain', 'f6A');
            cy.get('#boulderChart title').contains('V3: 2').should('exist');
            cy.get('nav .icon-cog').click();
            cy.get('#boulderChartGrades-font').check({ force: true });
            cy.get('#boulderChart title').contains('f6A: 1').should('exist');
            cy.get('#boulderChart title').contains('f6A+: 1').should('exist');
            cy.get('#boulderChart title').contains('f6B: 1').should('exist');
            cy.window().then((win) => expect(win.localStorage.getItem('progressBoulderGrades')).to.equal('font'));
        });

        it('charts and names boulders in British, V grades that share one together', () => {
            const goals = JSON.stringify({ '2026-09': [{ id: 1, type: 'climbs', amount: 2, kind: 'boulder', grade: 'V8' }] });
            cy.visit(appUrl + '/training/progress/', { onBeforeLoad: (win) => {
                win.localStorage.setItem('progressBoulderGrades', 'british');
                win.localStorage.setItem('trainingGoals', goals);
                win.localStorage.setItem('boulderLog', JSON.stringify([{ id: 1, date: '2026-09-10', climbs: ['V3', 'V7', 'f7B+'] }]));
            } });
            cy.get('#boulderChart title').contains('6b: 2').should('exist');
            cy.get('#boulderChart title').contains('5a: 1').should('exist');
            cy.get('#boulderChart').should('not.contain', 'V');
            cy.contains('hardest 6b').should('exist');
            cy.visit(appUrl + '/training/goals/');
            cy.get('.goal').eq(0).should('contain', '≥ 6b').and('have.class', 'met');
            cy.get('.goal').eq(0).find('.icon-wrench').click();
            cy.get('#goalGrade').should('have.value', 'V7');
            cy.get('#goalGrade option').then((options) => expect([...options].map((option) => option.textContent))
                .to.deep.equal(['Any grade', '4a', '4b', '4c', '5a', '5b', '5c', '6a', '6b', '6c', '7a', '7b', '7c']));
            openProfile();
            cy.get('#gradesDetails summary').click();
            cy.get('#boulderChartGrades-british').should('be.checked');
            cy.get('#boulderChartGrades-font').check({ force: true });
            cy.get('#boulderChartGrades-british').check({ force: true });
            cy.visit(appUrl + '/training/boulder/');
            cy.window().then((win) => expect(win.shownName('V8')).to.equal('6b'));
        });

        it('names goals in the grades picked on the goals and Profile pages, counting the same climbs', () => {
            const goals = JSON.stringify({ '2026-09': [{ id: 1, type: 'climbs', amount: 2, kind: 'boulder', grade: 'V4' },
                { id: 2, type: 'climbs', amount: 1, kind: 'sport', grade: '6b' }, { id: 3, type: 'climbs', amount: 1, kind: 'trad', grade: 'VS' }] });
            cy.visit(appUrl + '/training/goals/', { onBeforeLoad: (win) => {
                win.localStorage.setItem('trainingGoals', goals);
                win.localStorage.setItem('boulderLog', JSON.stringify([{ id: 1, date: '2026-09-10', climbs: ['V4', 'V3', 'V5'], sport: ['6b', '6a'] }]));
            } });
            cy.get('.goal').eq(0).should('contain', '≥ V4').and('have.class', 'met');
            cy.get('.goal').eq(0).find('.icon-wrench').click();
            cy.get('#goalGrade').should('have.value', 'V4');
            cy.get('nav .icon-cog').click();
            cy.get('#boulderChartGrades-font').check({ force: true });
            cy.get('#goalGrade').should('have.value', 'f6B');
            cy.get('.goal').eq(0).should('contain', '≥ f6B').and('have.class', 'met');
            openProfile();
            cy.get('#preferredGrades').should('not.be.visible');
            cy.get('#gradesDetails summary').click();
            cy.get('#preferredGrades').scrollIntoView().should('be.visible');
            cy.get('#boulderChartGrades-font').should('be.checked');
            cy.get('#boulderChartGrades-hueco').check({ force: true });
            cy.get('#sportChartGrades-yds').check({ force: true });
            cy.get('#tradChartGrades-uiaa').check({ force: true });
            cy.window().then((win) => expect(win.localStorage.getItem('boulderGradeSystem')).to.equal('hueco'));
            cy.get('.bottom-nav .goals-item').click();
            cy.get('.goal').eq(0).should('contain', '≥ V4');
            cy.get('.goal').eq(1).should('contain', '≥ 5.10d').and('have.class', 'met');
            cy.get('.goal').eq(2).should('contain', '≥ V').and('contain', '0 / 1');
            cy.visit(appUrl + '/training/progress/');
            cy.get('#sportChart title').contains('5.10d: 1').should('exist');
            cy.visit(appUrl + '/training/boulder/');
            cy.window().then((win) => expect(win.shownName('6b')).to.equal('5.10d'));
            cy.visit(appUrl + '/training/trad/');
            cy.get('#system-uiaa').should('be.checked');
            cy.window().then((win) => expect([win.shownName('6b'), win.shownName('VS'), win.shownName('V4')]).to.deep.equal(['5.10d', 'V', 'V4']));
        });

        it('names sport grades in Ewbank, 6c+ as 6c', () => {
            cy.visit(appUrl + '/training/progress/', { onBeforeLoad: (win) => {
                win.localStorage.setItem('boulderLog', JSON.stringify([{ id: 1, date: '2026-09-10', climbs: [], sport: ['6b', '6c', '6c+'] }]));
            } });
            openProfile();
            cy.get('#gradesDetails summary').click();
            cy.get('label[for="sportChartGrades-australian"]').should('have.text', 'Ewbank');
            cy.get('#sportChartGrades-australian').check({ force: true });
            cy.visit(appUrl + '/training/progress/');
            cy.get('#sportChart title').contains('20: 1').should('exist');
            cy.get('#sportChart title').contains('22: 2').should('exist');
            cy.contains('hardest 22').should('exist');
            ['boulder', 'trad'].forEach((app) => {
                cy.visit(appUrl + '/training/' + app + '/');
                cy.window().then((win) => expect([win.shownName('6b'), win.shownName('4a'), win.shownName('6c+')]).to.deep.equal(['20', '12', '22']));
            });
        });

        it('names trad grades in every system within the ranges of the conversion table on Logs', () => {
            cy.visit(appUrl + '/training/trad/', { onBeforeLoad: (win) => win.localStorage.setItem('tradLog', JSON.stringify([{ id: 1, date: '2026-09-10', climbs: ['HVD', 'E2'] }])) });
            cy.window().then((win) => {
                const uiaa = ['II', 'III', 'III+', 'IV-', 'IV', 'IV+', 'V-', 'V', 'V+', 'VI-', 'VI', 'VI+', 'VII-', 'VII', 'VII+', 'VIII-', 'VIII', 'VIII+', 'IX-', 'IX', 'IX+', 'X-', 'X', 'X+', 'XI-', 'XI', 'XI+', 'XII-'];
                const yds = ['5.3', '5.4', '5.5', '5.6', '5.7', '5.8', '5.9'].concat(['5.10', '5.11', '5.12', '5.13', '5.14', '5.15'].flatMap((each) => ['a', 'b', 'c', 'd'].map((letter) => each + letter)));
                const french = ['3a', '3b', '3c', '4a', '4b', '4c', '5a', '5b', '5c'].concat(['6', '7', '8', '9'].flatMap((each) => ['a', 'a+', 'b', 'b+', 'c', 'c+'].map((letter) => each + letter)));
                win.routeGradeTable.forEach((row) => [['uiaa', uiaa], ['yds', yds], ['french', french]].forEach(([system, order]) => {
                    const range = [].concat(row[system]).map((grade) => order.indexOf(grade));
                    expect(order.indexOf(win.tradName(system, row.uk)), row.uk + ' ' + system).to.be.within(range[0], range[range.length - 1]);
                }));
            });
            cy.get('#primaryButton').click();
            [['french', '6b'], ['yds', '5.10c'], ['norwegian', '6'], ['saxon', 'VIIIb'], ['brazilian', 'VI'], ['australian', '20']].forEach(([system, name]) => {
                cy.get('#system-' + system).check({ force: true });
                cy.get('#row-E2 .route-grade').should('have.text', name);
                cy.get('#row-E2 .route-colour').should('have.text', 'E2');
            });
            cy.visit(appUrl + '/training/progress/');
            cy.get('#tradChart title').contains('20: 1').should('exist');
            cy.get('#tradChart title').contains('10: 1').should('exist');   // HVD, as VD
        });
    });
});
