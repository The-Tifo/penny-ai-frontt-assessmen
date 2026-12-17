import { Component, Input, OnChanges, OnDestroy, OnInit, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { catchError, from, map, Observable, of, Subject, switchMap, takeUntil, tap } from 'rxjs';
import { CrApiService } from '../../api/cr-api.service';
import { SessionService } from '../../session/session.service';
import { CrDetail, LineItem, TimelineEntry } from '../../models/cr.models';
import { canApproveCr } from '../../common/permissions';
import { idle, loading, ViewState } from '../../common/view-state';
import { computeDiff, DiffRow } from '../diff.util';
import { formatMoney } from '../../common/money.util';

/**
 * Change Request DETAIL page: loads a CR and renders the diff/preview, the approval timeline, and
 * permission-aware Approve/Reject actions. `load`, the diff binding, and the template skeleton are
 * provided; the timeline ordering, permission gating, actions, and reject validation are yours.
 */
@Component({
	selector: 'app-cr-detail',
	standalone: true,
	imports: [CommonModule, ReactiveFormsModule],
	templateUrl: './cr-detail.component.html',
})
export class CrDetailComponent implements OnInit, OnChanges, OnDestroy {
	@Input() id!: string;

	state: ViewState<CrDetail> = idle();
	submitting = false;
	actionError?: string;
	// TODO: add validation so the form is invalid until a reason is entered.
	rejectControl = new FormControl('', { nonNullable: true });

	private readonly loadRequests = new Subject<string>();
	private readonly destroyed = new Subject<void>();

	constructor(private readonly api: CrApiService, private readonly session: SessionService) {}

	ngOnInit(): void {
		this.loadRequests
			.pipe(
				tap(() => (this.state = loading())),
				// switchMap drops the previous load, so a slow response can't overwrite a newer selection.
				switchMap((id) => this.fetch(id)),
				takeUntil(this.destroyed),
			)
			.subscribe((state) => (this.state = state));
		this.load();
	}

	ngOnChanges(changes: SimpleChanges): void {
		// The first value is loaded by ngOnInit.
		if (changes['id'] && !changes['id'].firstChange) {
			this.resetForNewCr();
			this.load();
		}
	}

	ngOnDestroy(): void {
		this.destroyed.next();
		this.destroyed.complete();
	}

	/** (Re)load the selected CR. */
	load(): void {
		this.loadRequests.next(this.id);
	}

	/** Never errors: a failed load becomes an error state, which keeps the load stream alive for Retry. */
	private fetch(id: string): Observable<ViewState<CrDetail>> {
		return from(this.api.getChangeRequest(this.session.user, id)).pipe(
			map((data): ViewState<CrDetail> => ({ status: 'loaded', data })),
			catchError((err: Error) => of<ViewState<CrDetail>>({ status: 'error', data: null, error: err.message })),
		);
	}

	private resetForNewCr(): void {
		this.submitting = false;
		this.actionError = undefined;
		this.rejectControl.reset('');
	}

	get detail(): CrDetail | null {
		return this.state.data;
	}

	get diff(): DiffRow[] {
		return this.detail ? computeDiff(this.detail.baselineLineItems, this.detail.proposedLineItems) : [];
	}

	/** Approval timeline, oldest-first. Sorts a copy: the API hands out its own audit array. */
	get timeline(): TimelineEntry[] {
		return [...(this.detail?.audit ?? [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
	}

	/** Whether the current user may approve the loaded CR: it must be pending AND covered by their policies. */
	get canApprove(): boolean {
		const cr = this.detail;
		return !!cr && cr.status === 'PENDING_APPROVAL' && canApproveCr(this.session.user, cr);
	}

	/** The policy convention has no reject action, so the approve policy grants both decisions. */
	get canReject(): boolean {
		return this.canApprove;
	}

	fmt(amount: number): string {
		return this.detail ? formatMoney(amount, this.detail.currency) : String(amount);
	}

	/** One side of a diff row. Includes the description, so a description-only change is visible. */
	lineText(line?: LineItem): string {
		return line ? `${line.description}: ${line.quantity} × ${this.fmt(line.unitPrice)}` : '—';
	}

	async approve(): Promise<void> {
		// TODO: perform the approve action through the API and reflect the outcome in the view.
		throw new Error('approve() not implemented');
	}

	async reject(): Promise<void> {
		// TODO: require a valid rejectControl, then perform the reject action through the API and
		//       reflect the outcome in the view.
		throw new Error('reject() not implemented');
	}
}
