describe('Topo editor', function () {
    const appUrl = Cypress.env('appUrl');
    const photo = 'website/img/topos/stoer/belay-position-on-stoer-sea-stack.jpg';

    const topoJson = () => cy.get('#json').invoke('val').then((v) => JSON.parse(v));

    function pointer(type, x, y) {
        cy.get('#overlay').trigger(type, x, y, { eventConstructor: 'PointerEvent', pointerId: 1, button: 0, force: true });
    }
    const click = (x, y) => { pointer('pointerdown', x, y); pointer('pointerup', x, y); };

    // photo pixels per CSS pixel of the drawn canvas
    function ratio() {
        return cy.window().then((win) => new Promise((resolve) => {
            const overlay = win.document.getElementById('overlay');
            const img = new win.Image();
            img.onload = () => resolve(img.naturalWidth / overlay.getBoundingClientRect().width);
            img.src = '/img/topos/stoer/belay-position-on-stoer-sea-stack.jpg';
        }));
    }

    function newTopoFromPhoto() {
        cy.clearLocalStorage();
        cy.visit(appUrl + '/topo-editor/');
        cy.get('#imageFile').selectFile(photo, { force: true });
        cy.get('#canvas[data-success="true"]');
    }

    it('opens a climb with nothing cached and downloads the whole climb file', () => {
        cy.clearLocalStorage();
        cy.visit(appUrl + '/topo-editor/?id=7');
        cy.get('#canvas[data-success="true"]');
        topoJson().then((file) => {
            expect(file.climbData.id).to.equal(7);
            expect(file.topoData.image).to.equal('/img/topos/idwal/crag.jpg');
            expect(file.topoData.pitches).to.have.length(4);
        });
        cy.contains('#items h3', 'Pitch 4');
        cy.get('#jsonId').should('not.have.attr', 'hidden');
        cy.get('#jsonId').should('have.text', '7.json');
        cy.window().then((win) => {
            cy.stub(win.URL, 'createObjectURL').callsFake((blob) => { win.__download = blob; return 'blob:test'; });
        });
        cy.get('#downloadJson').click();
        cy.window().then((win) => win.__download.text()).then((text) => {
            const file = JSON.parse(text);
            expect(file.climbData.id).to.equal(7);
            expect(file.topoData.route).to.have.length(24);
        });
    });

    it('moves lastUpdate on a second for a change, and to now for a major one', () => {
        cy.clearLocalStorage();
        cy.readFile('website/data/climbs/7.json').then((original) => {
            const then = Date.parse(original.climbData.lastUpdate);
            cy.visit(appUrl + '/topo-editor/?id=7');
            cy.get('#canvas[data-success="true"]');
            topoJson().its('climbData.lastUpdate').should('equal', original.climbData.lastUpdate);
            cy.get('#stamps').should('have.attr', 'hidden');

            cy.get('[data-topo="belaySize"]').clear().type('30');
            topoJson().then((file) => expect(Date.parse(file.climbData.lastUpdate)).to.equal(then + 1000));
            cy.get('#stamps').should('not.have.attr', 'hidden');
            cy.get('#stampClimb').should('have.text', new Date(then + 1000).toISOString());
            cy.readFile('website/data/data.json').then((data) => {
                const top = Math.max(Date.parse(data.lastUpdate) + 1000, then + 1000);
                cy.get('#stampTop').should('have.text', new Date(top).toISOString());
            });

            cy.get('#majorChange').check({ force: true });
            topoJson().then((file) => {
                expect(Date.parse(file.climbData.lastUpdate)).to.be.closeTo(Date.now(), 60000);
                cy.wait(1100);
                cy.get('[data-topo="belaySize"]').type('{backspace}5');
                cy.get('#stampClimb').should('have.text', file.climbData.lastUpdate);
                topoJson().its('climbData.lastUpdate').should('equal', file.climbData.lastUpdate);
            });
            cy.get('#majorChange').uncheck({ force: true });
            topoJson().then((file) => expect(Date.parse(file.climbData.lastUpdate)).to.equal(then + 1000));

            cy.contains('button', '+ Alternative').click();
            topoJson().then((file) => expect(Date.parse(file.climbData.lastUpdate)).to.be.closeTo(Date.now(), 60000));
        });
    });

    it('sizes the info box and its text', () => {
        cy.clearLocalStorage();
        cy.visit(appUrl + '/topo-editor/?id=7');
        cy.get('#canvas[data-success="true"]');
        topoJson().its('topoData').should('not.have.property', 'bannerSize');
        cy.get('[data-topo="bannerSize"]').should('have.value', '100');
        cy.window().then((win) => {
            const proto = win.CanvasRenderingContext2D.prototype;
            const fillText = proto.fillText;
            win.__fonts = [];
            proto.fillText = function (text, ...at) {
                if (text === 'multi-pitch.com') win.__fonts.push(parseFloat(this.font));
                return fillText.call(this, text, ...at);
            };
        });
        cy.get('#c1').uncheck({ force: true }).check({ force: true });
        cy.window().its('__fonts').should('have.length.at.least', 1);
        cy.get('[data-topo="bannerSize"]').invoke('val', '50').trigger('input');
        topoJson().its('topoData.bannerSize').should('equal', 50);
        cy.window().its('__fonts').should((fonts) => {
            expect(fonts.at(-1)).to.be.closeTo(fonts[0] / 2, 0.1);
        });
    });

    it('downloads the pre-drawn topo images at the README widths, named from the climb', () => {
        cy.clearLocalStorage();
        cy.visit(appUrl + '/topo-editor/?id=7');
        cy.get('#canvas[data-success="true"]');
        cy.window().then((win) => {
            win.__saved = [];
            const blobs = new Map();
            cy.stub(win.URL, 'createObjectURL').callsFake((blob) => { const url = 'blob:t' + blobs.size; blobs.set(url, blob); return url; });
            cy.stub(win.HTMLAnchorElement.prototype, 'click').callsFake(function () { win.__saved.push({ name: this.download, blob: blobs.get(this.getAttribute('href')) }); });
        });
        cy.get('#downloadImages').click();
        cy.get('#downloadImages', { timeout: 20000 }).should('not.be.disabled');
        cy.window().then((win) => Promise.all(win.__saved.map((s) => win.createImageBitmap(s.blob).then((b) => [s.name, b.width])))).then((saved) => {
            const name = 'idwal-slabs-multi-pitch-climbing-ordinary-route-topo';
            expect(saved).to.deep.equal([[name + '.jpg', 4000], [name + '-small.jpg', 1080], [name + '-medium.jpg', 1600], [name + '-large.jpg', 2160]]);
        });
    });

    it('sets dataFile from the photo width for a drawn topo, and for one without only once its images are made', () => {
        cy.clearLocalStorage();
        // 52: a drawn topo (5) on a 1957px photo, too narrow for -large
        cy.visit(appUrl + '/topo-editor/?id=52');
        cy.get('#canvas[data-success="true"]');
        topoJson().its('climbData.topo.dataFile').should('equal', 4);

        // 45: no drawn topo (0) and no sized images, on a 6000px photo
        cy.visit(appUrl + '/topo-editor/?id=45');
        cy.get('#canvas[data-success="true"]');
        topoJson().its('climbData.topo.dataFile').should('equal', 0);
        cy.window().then((win) => {
            cy.stub(win.URL, 'createObjectURL').returns('blob:test');
            cy.stub(win.HTMLAnchorElement.prototype, 'click');
        });
        cy.get('#downloadImages').click();
        cy.get('#downloadImages', { timeout: 20000 }).should('not.be.disabled');
        topoJson().its('climbData.topo.dataFile').should('equal', 5);
    });

    it('starts a blank topo from an image file', () => {
        newTopoFromPhoto();
        topoJson().then((t) => {
            expect(t.image).to.equal('/img/topos/belay-position-on-stoer-sea-stack.jpg');
            expect(t.route).to.have.length(0);
            expect(t.pitches).to.have.length(0);
        });
        cy.get('#jsonId').should('have.attr', 'hidden');
    });

    it('adds, drags, deletes and undoes route points in photo pixels', () => {
        newTopoFromPhoto();
        cy.contains('label', 'Add points').click();
        click(100, 100);
        click(150, 60);
        click(200, 30);
        ratio().then((r) => {
            topoJson().then((t) => {
                expect(t.route).to.have.length(3);
                expect(t.route[0][0]).to.be.closeTo(100 * r, r + 1);
                expect(t.route[1][1]).to.be.closeTo(60 * r, r + 1);
            });

            cy.contains('label', 'Select').click();
            pointer('pointerdown', 150, 60);
            pointer('pointermove', 170, 90);
            pointer('pointerup', 170, 90);
            topoJson().then((t) => {
                expect(t.route[1][0]).to.be.closeTo(170 * r, r + 1);
                expect(t.route[1][1]).to.be.closeTo(90 * r, r + 1);
            });
        });

        cy.get('body').type('{del}');
        topoJson().its('route').should('have.length', 2);
        cy.get('#undo').click();
        topoJson().its('route').should('have.length', 3);
        cy.get('#undo').click();
        ratio().then((r) => {
            topoJson().then((t) => expect(t.route[1][0]).to.be.closeTo(150 * r, r + 1));
        });
        cy.get('#redo').click();
        ratio().then((r) => {
            topoJson().then((t) => expect(t.route[1][0]).to.be.closeTo(170 * r, r + 1));
        });
    });

    it('marks a stretch of line as behind the rock, keeping it on its points as points come and go', () => {
        newTopoFromPhoto();
        cy.contains('label', 'Add points').click();
        click(100, 100);
        click(150, 80);
        click(200, 60);
        click(250, 40);
        cy.contains('label', 'Select').click();
        cy.contains('#items button', 'Behind').should('not.be.disabled');

        click(150, 80);
        cy.contains('#items button', 'Behind').click();
        cy.contains('#items button', 'Behind').should('have.attr', 'aria-pressed', 'true');
        click(250, 40);
        topoJson().its('routeBehind').should('deep.equal', [[1, 3]]);
        cy.contains('#items button', 'Behind').should('have.attr', 'aria-pressed', 'false');

        click(100, 100);
        cy.get('body').type('{del}');
        topoJson().its('routeBehind').should('deep.equal', [[0, 2]]);
        cy.get('#undo').click();
        topoJson().its('routeBehind').should('deep.equal', [[1, 3]]);

        cy.contains('#items button', '1–3').click();
        topoJson().should('not.have.property', 'routeBehind');
    });

    it('crops the photo, downloads it under the image name and moves every point to match', () => {
        newTopoFromPhoto();
        cy.contains('label', 'Add points').click();
        click(100, 100);
        click(200, 150);
        cy.window().then((win) => {
            win.__saved = [];
            cy.stub(win.HTMLAnchorElement.prototype, 'click').callsFake(function () { win.__saved.push(this.download); });
        });
        ratio().then((r) => {
            topoJson().then((before) => {
                cy.contains('label', 'Crop').click();
                cy.get('#cropBar').should('have.attr', 'hidden');
                pointer('pointerdown', 50, 60);
                pointer('pointermove', 300, 250);
                pointer('pointerup', 300, 250);
                cy.get('#cropBar').should('not.have.attr', 'hidden');
                cy.get('#applyCrop').click();
                cy.window().its('__saved').should('deep.equal', ['belay-position-on-stoer-sea-stack.jpg']);
                cy.get('#json').should((box) => {
                    const after = JSON.parse(box.val());
                    expect(after.route[0][0]).to.be.closeTo(before.route[0][0] - 50 * r, r + 1);
                    expect(after.route[1][1]).to.be.closeTo(before.route[1][1] - 60 * r, r + 1);
                });
                cy.get('#undo').should('be.disabled');
                cy.get('input[name="tool"][value="select"]').should('be.checked');
            });
        });
    });

    it('places a new pitch\'s belay then its label, and types its grade', () => {
        newTopoFromPhoto();
        cy.contains('button', '+ Pitch').click();
        click(120, 120);
        click(160, 120);
        cy.contains('#items label', 'Grade').find('input').type('4b');
        topoJson().then((t) => {
            expect(t.pitches).to.have.length(1);
            expect(t.pitches[0].belayPosition).to.have.length(2);
            expect(t.pitches[0].labelPosition).to.have.length(2);
            expect(t.pitches[0].grade).to.equal('4b');
        });
    });

    it('applies pasted JSON and keeps a draft to restore', () => {
        newTopoFromPhoto();
        topoJson().then((t) => {
            const edited = { ...t, title: 'Pasted', route: [[10, 10], [20, 20]] };
            cy.get('#json').invoke('val', JSON.stringify(edited));
        });
        cy.get('#applyJson').click();
        topoJson().then((t) => {
            expect(t.title).to.equal('Pasted');
            expect(t.route).to.have.length(2);
        });
        cy.get('[data-topo="title"]').should('have.value', 'Pasted');

        cy.visit(appUrl + '/topo-editor/');
        cy.get('#restoreDraft').should('be.visible').click();
        topoJson().its('title').should('equal', 'Pasted');
    });
});
