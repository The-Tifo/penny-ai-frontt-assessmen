import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CrDetailComponent } from './cr-detail.component';
import { SessionService } from '../../session/session.service';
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
