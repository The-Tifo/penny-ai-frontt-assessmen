import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CrListComponent } from './cr-list.component';
import { SessionService } from '../../session/session.service';
import { CrApiService } from '../../api/cr-api.service';
import { users } from '../../api/fixtures';
import { CrSummary, ReqUser } from '../../models/cr.models';

const flush = () => new Promise((r) => setTimeout(r, 0));

async function render(user: ReqUser): Promise<ComponentFixture<CrListComponent>> {
	TestBed.configureTestingModule({
		imports: [CrListComponent],
		providers: [{ provide: SessionService, useValue: { user } }],
	});
	await TestBed.compileComponents();
	const fixture = TestBed.createComponent(CrListComponent);
	fixture.detectChanges(); // ngOnInit -> load()
	await flush(); // let the mock API resolve
	fixture.detectChanges(); // render the loaded/empty state
	return fixture;
}

/** First cell (the id) of every rendered row. */
const ids = (fixture: ComponentFixture<CrListComponent>): string[] =>
	Array.from<HTMLTableRowElement>(fixture.nativeElement.querySelectorAll('.cr-list__row')).map((row) => row.cells[0].textContent);

const find = (fixture: ComponentFixture<CrListComponent>, selector: string): HTMLElement | null =>
	fixture.nativeElement.querySelector(selector);

function chooseStatus(fixture: ComponentFixture<CrListComponent>, status: string): void {
	const filter = find(fixture, '.cr-list__filter') as HTMLSelectElement;
	filter.value = status;
	filter.dispatchEvent(new Event('change'));
	fixture.detectChanges();
}

describe('CrListComponent', () => {
	it('renders a row per change request in the user org', async () => {
		const fixture = await render(users.approver);
		expect(fixture.nativeElement.querySelectorAll('.cr-list__row').length).toBe(3); // org-alpha: CR-1, CR-2, CR-3
	});

	it('shows the empty state when the org has no change requests', async () => {
		const fixture = await render({ id: 'x', orgCode: 'org-empty', policies: ['cr_r_o'] });
		expect(fixture.nativeElement.querySelector('.cr-list__empty')).not.toBeNull();
		expect(fixture.nativeElement.querySelector('.cr-list__table')).toBeNull();
	});

	it('narrows the table to the chosen status, and ALL brings every row back', async () => {
		const fixture = await render(users.approver);
		chooseStatus(fixture, 'PENDING_APPROVAL');
		expect(ids(fixture)).toEqual(['CR-1']);
		chooseStatus(fixture, 'DRAFT');
		expect(ids(fixture)).toEqual(['CR-3']);
		chooseStatus(fixture, 'ALL');
		expect(ids(fixture)).toEqual(['CR-1', 'CR-2', 'CR-3']);
	});

	it('says so when no row matches the filter, distinctly from an empty org', async () => {
		const fixture = await render(users.approver);
		expect(find(fixture, '.cr-list__no-match')).toBeNull();
		chooseStatus(fixture, 'CANCELLED');
		expect(find(fixture, '.cr-list__no-match').textContent).toContain('No change requests match this filter.');
		expect(find(fixture, '.cr-list__table')).toBeNull();
		expect(find(fixture, '.cr-list__empty')).toBeNull();
	});

	it('shows loading, then an error whose Retry loads the rows and keeps the filter', async () => {
		const fixture = await render(users.approver);
		chooseStatus(fixture, 'PENDING_APPROVAL');
		TestBed.inject(CrApiService).failNext = true;
		void fixture.componentInstance.load();
		fixture.detectChanges();
		expect(find(fixture, '.cr-list__loading')).not.toBeNull();
		expect(find(fixture, '.cr-list__table')).toBeNull();

		await flush();
		fixture.detectChanges();
		expect(find(fixture, '.cr-list__loading')).toBeNull();
		expect(find(fixture, '.cr-list__error').textContent).toContain("Couldn't load change requests: Network error");

		find(fixture, '.cr-list__error button').click();
		await flush();
		fixture.detectChanges();
		expect(find(fixture, '.cr-list__error')).toBeNull();
		expect(ids(fixture)).toEqual(['CR-1']);
	});

	it('shows each user only the change requests of their own org', async () => {
		const fixture = await render(users.otherOrg);
		expect(ids(fixture)).toEqual(['CR-9']);
	});

	it('emits the id of the clicked row', async () => {
		const fixture = await render(users.approver);
		const selected: string[] = [];
		fixture.componentInstance.select.subscribe((id) => selected.push(id));
		(fixture.nativeElement.querySelectorAll('.cr-list__row')[1] as HTMLElement).click();
		expect(selected).toEqual(['CR-2']);
	});

	it('renders each delta as money in the CR currency', async () => {
		const fixture = await render(users.approver);
		const deltas = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.cr-list__delta')).map((el) => el.textContent);
		expect(deltas).toEqual(['USD 500.00', 'USD 0.00', 'USD 0.00']);
	});

	it('ignores an older load that resolves after a newer one', async () => {
		const fixture = await render(users.approver);
		const api = TestBed.inject(CrApiService);
		const [first, second] = fixture.componentInstance.state.data;
		const resolvers: ((rows: CrSummary[]) => void)[] = [];
		jest.spyOn(api, 'listChangeRequests').mockImplementation(() => new Promise((resolve) => resolvers.push(resolve)));
		void fixture.componentInstance.load();
		void fixture.componentInstance.load();
		resolvers[1]([second]);
		await flush(); // the newer response is applied before the older one arrives
		resolvers[0]([first]);
		await flush();
		fixture.detectChanges();
		expect(ids(fixture)).toEqual(['CR-2']);
	});
});
