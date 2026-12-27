const climbsData = require('../../website/data/data.json');

describe('Load the website page', function () {
    const appUrl = Cypress.env('appUrl');
    
    it('Make sure that we display the right number of cards', () => {
        var numberOfPublishCard = climbsData.climbs.filter(c => c.status === "publish").length;
		cy.visit(appUrl)
		cy.get('#cardHolder .card').should('have.length', numberOfPublishCard)
    })

    it('Make sure advanced filters open on click', () => {
		cy.visit(appUrl)
		cy.get('.filter-toggle').click()
		cy.get('#advancedFilters').should('have.attr', 'style', 'display: flex;')
    });

    it('Make sure the correct cards are removed when an advanced filter is un-checked', () => {
		cy.visit(appUrl)
		cy.get('.filter-toggle').click()
		cy.get('#abseil').click()
		cy.get('#12').should('have.attr', 'style', 'display: none;')
    });

    it('Make sure cards are favourited when clicked', () => {
		cy.visit(appUrl)
		cy.get('div[data-climb-id="25"] .climb-status').click().click()
		cy.get('#25Status').should('have.attr', 'data-status', 'done')
    });
    
    it('Make that we can click a card and see a overlay', () => {
		const card = climbsData.climbs[6];
		cy.visit(appUrl)
		cy.get('div[data-climb-id="' + card.id + '"] a.open-tile').click()
		cy.get('#climbCardDetails .big-card-body h1').contains(card.cliff + ' - ' + card.routeName)
    });

  
    it('Make the dynamic topo images load', () => {
		const card = climbsData.climbs[6];
		cy.visit(appUrl)
		cy.get('div[data-climb-id="16"] a.open-tile').click()
		cy.get('label[for="c3"]').click({force: true})
		cy.get('#canvas[data-success="true"]')
    });

    it('Validates each published climb file matches the main data names', { defaultCommandTimeout: 6000 }, () => {
        cy.readFile('website/data/data.json').then((data) => { 
            expect(data.climbs).to.be.an('array');

            data.climbs
                .filter((climb) => climb.status === 'publish')
                .forEach((climb) => {
                    cy.readFile(`website/data/climbs/${climb.id}.json`).then((fileData) => {
                        const climbData = fileData.climbData || {};
                        expect(climbData.routeName).to.equal(climb.routeName);
                        expect(climbData.cliff).to.equal(climb.cliff);
                    });
                });
        });
    });

    it('opens and closes the lightbox via click on blog anchors page', () => {
        const slug = '/blog/a-very-un-british-way-to-build-climbing-anchors/';
        cy.visit(appUrl + slug);
        cy.get('img[onclick*="openLightBox("]').first().click();

        cy.get('#lightbox-overlay').should('be.visible');
        cy.get('#modalStart').should('be.visible').invoke('attr', 'src').should('include', '/img/blog/anchors');

        cy.get('#lightbox-close').click();
        cy.get('#lightbox-overlay').should('not.be.visible');
    });

    it('closes the lightbox with Escape key on blog anchors page', () => {
        const slug = '/blog/a-very-un-british-way-to-build-climbing-anchors/';
        cy.visit(appUrl + slug);
        cy.get('img[onclick*="openLightBox("]').first().click();

        cy.get('#lightbox-overlay').should('be.visible');
        cy.get('body').type('{esc}');
        cy.get('#lightbox-overlay').should('not.be.visible');
    });

    it('should filter cards when grade range is adjusted', () => {
        cy.visit(appUrl);
        cy.get('.filter-toggle').click();
        cy.get('#gradeRange1').invoke('val', 3).trigger('input', {force: true});
        cy.get('#gradeRange2').invoke('val', 5).trigger('input', {force: true});
        // Verify filters were applied and cards are still displayed
        cy.get('.card').should('have.length.greaterThan', 0);
    });

    it('names the grade filter in the system picked, by the master conversions', () => {
        const shown = { BAS: ['Diff', 'E1'], UIAA: ['II', 'VI'], YDS: ['5.3', '5.10a'], FS: ['3a', '6a'], N: ['3', '6-'], ALP: ['PD-', 'TD'] };
        cy.visit(appUrl);
        cy.get('#cardHolder .card').should('exist');
        cy.window().then((win) => Object.keys(shown).forEach((system) => {
            win.localStorage.setItem('gradePreference', system);
            win.showVal('grade');
            expect(['grade1', 'grade2'].map((id) => win.document.getElementById(id).textContent)).to.deep.equal(shown[system]);
        }));
    });

    it('toggles dark mode, persists it across pages and switches back', () => {
        // the default follows the OS preference, so pin the starting point
        // to make the test deterministic on any machine
        cy.visit(appUrl, { onBeforeLoad(win) { win.localStorage.setItem('theme', 'light'); } });
        cy.get('html').should('not.have.attr', 'data-theme');

        cy.get('.theme-toggle').click();
        cy.get('html').should('have.attr', 'data-theme', 'dark');

        // the choice must survive navigation to a different page
        cy.visit(appUrl + '/about/');
        cy.get('html').should('have.attr', 'data-theme', 'dark');

        cy.get('.theme-toggle').click();
        cy.get('html').should('not.have.attr', 'data-theme');
    });
});
