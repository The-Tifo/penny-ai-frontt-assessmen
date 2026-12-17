import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CrApiService } from '../api/cr-api.service';
import { AppComponent } from './app.component';

describe('AppComponent', () => {
	let fixture: ComponentFixture<AppComponent>;
	let api: CrApiService;

	const find = <T extends HTMLElement>(selector: string): T => fixture.nativeElement.querySelector(selector);
	const listStatuses = (): string[] =>
		Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.cr-list__row .cr-status')).map((el) => el.textContent);
	// The default covers a chained call: the fake clock puts a 0 ms timer created during a tick at +1 ms.
	async function advance(ms = 5): Promise<void> {
		await jest.advanceTimersByTimeAsync(ms);
		fixture.detectChanges();
	}

	beforeEach(async () => {
		jest.useFakeTimers();
		TestBed.configureTestingModule({ imports: [AppComponent] });
		api = TestBed.inject(CrApiService);
		fixture = TestBed.createComponent(AppComponent);
		fixture.detectChanges();
		await advance();
	});
	afterEach(() => jest.useRealTimers());

	it('opens the CR whose row is clicked', async () => {
		expect(find('.cr-detail__header h2').textContent).toBe('Add 1 unit of SKU-A');
		find('.cr-list__row:nth-child(3)').click();
		fixture.detectChanges();
		await advance();
		expect(find('.cr-detail__header h2').textContent).toBe('Extend agreement term');
	});

	it('updates the list row after an approval', async () => {
		expect(listStatuses()).toEqual(['PENDING_APPROVAL', 'APPLIED', 'DRAFT']);
		find('.cr-actions__approve').click();
		await advance(); // the approval settles, then the list reloads
		expect(listStatuses()).toEqual(['APPROVED', 'APPLIED', 'DRAFT']);
	});

	it('updates the list row once Refresh has settled a failed approval', async () => {
		api.failNext = true;
		find('.cr-actions__approve').click();
		await advance();
		expect(listStatuses()).toEqual(['PENDING_APPROVAL', 'APPLIED', 'DRAFT']);
		find('.cr-actions__refresh').click();
		await advance();
		expect(listStatuses()).toEqual(['APPROVED', 'APPLIED', 'DRAFT']);
	});

	it.each([false, true])('updates the list row when the user moved on before the approval settled (failed: %s)', async (fails) => {
		api.latencyMs = 100;
		find('.cr-actions__approve').click();
		api.latencyMs = 0;
		find('.cr-list__row:nth-child(3)').click();
		fixture.detectChanges();
		await advance();
		api.failNext = fails;
		await advance(105);
		expect(find('.cr-detail__header h2').textContent).toBe('Extend agreement term');
		expect(listStatuses()).toEqual(['APPROVED', 'APPLIED', 'DRAFT']);
	});

	it('shows the other org only its own data after switching user', async () => {
		fixture.componentInstance.switchUser('otherOrg');
		fixture.detectChanges();
		await advance(); // the shell recreates the panes
		await advance();
		expect(find('.cr-list__row td').textContent).toBe('CR-9');
		expect(listStatuses()).toEqual(['PENDING_APPROVAL']);
		expect(find('.cr-detail__error').textContent).toContain('Not found'); // CR-1 was still selected
	});

	it('drives the mock API from the demo controls, and unticks "Fail next call" once used', async () => {
		const latency = find<HTMLInputElement>('.app-demo__latency');
		latency.value = '50';
		latency.dispatchEvent(new Event('input'));
		expect(api.latencyMs).toBe(50);
		find('.app-demo__fail').click();
		expect(api.failNext).toBe(true);
		fixture.detectChanges();
		find('.cr-actions__approve').click();
		await advance(50);
		expect(find('.cr-actions__error').textContent).toContain('Network error');
		expect(find<HTMLInputElement>('.app-demo__fail').checked).toBe(false);
	});
});
