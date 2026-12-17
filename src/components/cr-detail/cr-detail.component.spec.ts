import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CrDetailComponent } from './cr-detail.component';
import { SessionService } from '../../session/session.service';
import { CrApiService } from '../../api/cr-api.service';
import { users } from '../../api/fixtures';
import { ReqUser } from '../../models/cr.models';

const flush = () => new Promise((r) => setTimeout(r, 0));

async function render(user: ReqUser, id: string): Promise<ComponentFixture<CrDetailComponent>> {
	TestBed.configureTestingModule({
		imports: [CrDetailComponent],
		providers: [{ provide: SessionService, useValue: { user } }],
	});
	await TestBed.compileComponents();
	const fixture = TestBed.createComponent(CrDetailComponent);
	fixture.componentInstance.id = id;
	fixture.detectChanges(); // ngOnInit -> load()
	await flush(); // let the mock API resolve
	fixture.detectChanges(); // render the loaded state
	return fixture;
}

const texts = (fixture: ComponentFixture<CrDetailComponent>, selector: string): string[] =>
	Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll(selector)).map((el) => el.textContent.trim().replace(/\s+/g, ' '));

/** Cell texts per diff row. */
const diffCells = (fixture: ComponentFixture<CrDetailComponent>): string[][] =>
	Array.from<HTMLTableRowElement>(fixture.nativeElement.querySelectorAll('.cr-diff__row')).map((row) =>
		Array.from(row.cells).map((cell) => cell.textContent.trim()),
	);

/** Let pending mock-API timers up to `ms` fire, then render. Needs jest fake timers. */
async function advance(fixture: ComponentFixture<CrDetailComponent>, ms = 0): Promise<void> {
	await jest.advanceTimersByTimeAsync(ms);
	fixture.detectChanges();
}

/** Render under fake timers, with the CR loaded. The API is returned for driving latencyMs / failNext. */
async function renderWithTimers(user: ReqUser, id: string) {
	TestBed.configureTestingModule({
		imports: [CrDetailComponent],
		providers: [{ provide: SessionService, useValue: { user } }],
	});
	const api = TestBed.inject(CrApiService);
	const fixture = TestBed.createComponent(CrDetailComponent);
	fixture.componentRef.setInput('id', id);
	fixture.detectChanges();
	await advance(fixture);
	return { fixture, api, component: fixture.componentInstance };
}

/** Change the selected CR the way the shell does, through the input binding. */
function select(fixture: ComponentFixture<CrDetailComponent>, id: string): void {
	fixture.componentRef.setInput('id', id);
	fixture.detectChanges();
}

describe('CrDetailComponent', () => {
	it('loads and renders the change request title', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(fixture.nativeElement.querySelector('.cr-detail__header h2').textContent).toContain('Add 1 unit of SKU-A');
	});

	it('disables Approve for a read-only viewer on a pending CR', async () => {
		const fixture = await render(users.viewer, 'CR-1'); // viewer: cr_r_o only; CR-1 is PENDING_APPROVAL
		const approveBtn: HTMLButtonElement = fixture.nativeElement.querySelector('.cr-actions__approve');
		expect(approveBtn.disabled).toBe(true);
	});

	it('renders the timeline oldest first without reordering the API data', async () => {
		const fixture = await render(users.approver, 'CR-1'); // stored newest first
		expect(texts(fixture, '.cr-timeline__action')).toEqual(['CREATE', 'SUBMIT', 'SEND_FOR_APPROVAL']);
		expect(fixture.componentInstance.detail.audit.map((e) => e.action)).toEqual(['SEND_FOR_APPROVAL', 'SUBMIT', 'CREATE']);
	});

	it('renders each diff row with its kind and both sides of the line', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(diffCells(fixture)).toEqual([
			['SKU-A', 'changed', 'Widget A: 10 × USD 500.00', 'Widget A: 11 × USD 500.00'],
			['SKU-B', 'unchanged', 'Widget B: 30 × USD 100.00', 'Widget B: 30 × USD 100.00'],
		]);
	});

	it('renders added and removed lines with a dash on the missing side', async () => {
		const fixture = await render(users.approver, 'CR-1');
		const [lineA, lineB] = fixture.componentInstance.detail.baselineLineItems;
		const data = { ...fixture.componentInstance.detail, baselineLineItems: [lineA], proposedLineItems: [lineB] };
		fixture.componentInstance.state = { status: 'loaded', data };
		fixture.detectChanges();
		expect(diffCells(fixture)).toEqual([
			['SKU-A', 'removed', 'Widget A: 10 × USD 500.00', '—'],
			['SKU-B', 'added', '—', 'Widget B: 30 × USD 100.00'],
		]);
	});

	it('shows what differs when only the description changed', async () => {
		const fixture = await render(users.approver, 'CR-2');
		expect(texts(fixture, '.cr-diff__kind')).toEqual(['changed']);
		expect(texts(fixture, '.cr-diff__baseline')[0]).toContain('Widget B:');
		expect(texts(fixture, '.cr-diff__proposed')[0]).toContain('Widget B (new supplier):');
	});

	it('renders baseline total, new total and delta as money', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(texts(fixture, '.cr-detail__totals')).toEqual(['USD 8,000.00 → USD 8,500.00 (Δ USD 500.00)']);
	});

	it('keeps the minus sign on a delta that lowers the total', async () => {
		const fixture = await render(users.approver, 'CR-1');
		fixture.componentInstance.state = { status: 'loaded', data: { ...fixture.componentInstance.detail, delta: -1500 } };
		fixture.detectChanges();
		expect(texts(fixture, '.cr-detail__delta')).toEqual(['(Δ USD -1,500.00)']);
	});
});

describe('CrDetailComponent loading', () => {
	beforeEach(() => jest.useFakeTimers());
	afterEach(() => jest.useRealTimers());

	it('reloads when another CR is selected, showing loading in between', async () => {
		const { fixture, api } = await renderWithTimers(users.approver, 'CR-1');
		api.latencyMs = 50;
		select(fixture, 'CR-3');
		expect(fixture.nativeElement.querySelector('.cr-detail__loading')).not.toBeNull();
		expect(fixture.nativeElement.querySelector('.cr-detail__header')).toBeNull();
		await advance(fixture, 50);
		expect(texts(fixture, '.cr-detail__header h2')).toEqual(['Extend agreement term']);
	});

	it('ignores a slow load for a CR that is no longer selected', async () => {
		const { fixture, api } = await renderWithTimers(users.approver, 'CR-2');
		api.latencyMs = 100;
		select(fixture, 'CR-1');
		api.latencyMs = 10;
		select(fixture, 'CR-3');
		await advance(fixture, 10);
		expect(texts(fixture, '.cr-detail__header h2')).toEqual(['Extend agreement term']);
		await advance(fixture, 200); // CR-1 resolves now, after CR-3
		expect(texts(fixture, '.cr-detail__header h2')).toEqual(['Extend agreement term']);
	});

	it('shows the error with a Retry that recovers', async () => {
		const { fixture, api, component } = await renderWithTimers(users.approver, 'CR-1');
		api.failNext = true;
		component.load();
		await advance(fixture);
		expect(texts(fixture, '.cr-detail__error p')).toEqual(["Couldn't load this change request: Network error"]);
		fixture.nativeElement.querySelector('.cr-detail__error button').click();
		await advance(fixture);
		expect(fixture.nativeElement.querySelector('.cr-detail__error')).toBeNull();
		expect(texts(fixture, '.cr-detail__header h2')).toEqual(['Add 1 unit of SKU-A']);
	});

	it('does not open a CR from another org', async () => {
		const { fixture } = await renderWithTimers(users.otherOrg, 'CR-1');
		expect(texts(fixture, '.cr-detail__error p')).toEqual(["Couldn't load this change request: Not found"]);
		expect(fixture.nativeElement.querySelector('.cr-detail__header')).toBeNull();
	});

	it('clears a half-typed rejection reason when another CR is selected', async () => {
		const { fixture, component } = await renderWithTimers(users.approver, 'CR-1');
		component.rejectControl.setValue('Too expensive');
		component.rejectControl.markAsTouched();
		select(fixture, 'CR-3');
		await advance(fixture);
		expect(component.rejectControl.value).toBe('');
		expect(component.rejectControl.touched).toBe(false);
	});

	it('stops listening to a pending load once destroyed', async () => {
		const { fixture, api, component } = await renderWithTimers(users.approver, 'CR-1');
		api.latencyMs = 50;
		component.load();
		fixture.destroy();
		await jest.advanceTimersByTimeAsync(50);
		expect(component.state.status).toBe('loading');
	});
});
