import { Component, EventEmitter, Input, OnChanges, OnDestroy, OnInit, Output, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AbstractControl, FormControl, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { catchError, from, map, Observable, of, Subject, switchMap, takeUntil, tap } from 'rxjs';
import { CrApiService } from '../../api/cr-api.service';
import { SessionService } from '../../session/session.service';
import { CrDetail, LineItem, ReqUser, TimelineEntry } from '../../models/cr.models';
import { canApproveCr, canApprovePolicy } from '../../common/permissions';
import { idle, loading, ViewState } from '../../common/view-state';
import { computeDiff, DiffRow } from '../diff.util';
import { formatMoney } from '../../common/money.util';

/** Like Validators.required, but whitespace alone doesn't count as a reason. */
function notBlank(control: AbstractControl<string>): ValidationErrors | null {
	return control.value?.trim() ? null : { required: true };
}

/**
 * Change Request DETAIL page: loads the selected CR and renders the diff/preview, the approval
 * timeline, and permission-aware Approve/Reject actions.
 */
@Component({
	selector: 'app-cr-detail',
	standalone: true,
	imports: [CommonModule, ReactiveFormsModule],
	templateUrl: './cr-detail.component.html',
})
export class CrDetailComponent implements OnInit, OnChanges, OnDestroy {
	@Input() id!: string;
	/** A CR may have changed on the server, so anything else showing it should re-read. */
	@Output() changed = new EventEmitter<string>();

	state: ViewState<CrDetail> = idle();
	submitting = false;
	actionError?: string;
	/** Set when an action fails: its outcome is unknown, so nothing may be retried until the CR is re-read. */
	actionsLocked = false;
	rejectControl = new FormControl('', { nonNullable: true, validators: [notBlank, Validators.maxLength(500)] });
	/** Timestamp source for actions; tests replace it. */
	now = (): string => new Date().toISOString();

	/** Identifies the latest action. Bumping it makes any response still in flight stale. */
	private actionSeq = 0;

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
			.subscribe((state) => {
				this.state = state;
				// Only a successful read settles what a failed action really did. A failed one keeps the lock.
				if (state.status === 'loaded') {
					if (this.actionsLocked) this.changed.emit(state.data.id);
					this.unlockActions();
				}
			});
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
		this.actionSeq++;
		this.destroyed.next();
		this.destroyed.complete();
	}

	/** (Re)load the selected CR. */
	load(): void {
		this.loadRequests.next(this.id);
	}

	/** Re-read the CR after a failed action, to find out whether it went through. */
	refresh(): void {
		if (!this.submitting) this.load();
	}

	/** Never errors: a failed load becomes an error state, which keeps the load stream alive for Retry. */
	private fetch(id: string): Observable<ViewState<CrDetail>> {
		return from(this.api.getChangeRequest(this.session.user, id)).pipe(
			map((data): ViewState<CrDetail> => ({ status: 'loaded', data })),
			catchError((err: Error) => of<ViewState<CrDetail>>({ status: 'error', data: null, error: err.message })),
		);
	}

	private resetForNewCr(): void {
		this.actionSeq++;
		this.submitting = false;
		this.unlockActions();
		this.rejectControl.reset('');
	}

	private unlockActions(): void {
		this.actionsLocked = false;
		this.actionError = undefined;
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

	/** The CR is awaiting a decision that the current user's policies let them make. */
	get isActionable(): boolean {
		const cr = this.detail;
		return !!cr && cr.status === 'PENDING_APPROVAL' && canApproveCr(this.session.user, cr);
	}

	/** Whether Approve may run right now. Also false while a failed action is unresolved. */
	get canApprove(): boolean {
		return this.isActionable && !this.actionsLocked;
	}

	/** The policy convention has no reject action, so the approve policy grants both decisions. */
	get canReject(): boolean {
		return this.canApprove;
	}

	/** Why no action is offered, so that disabled controls are never unexplained. */
	get noActionReason(): string | null {
		const cr = this.detail;
		if (!cr || this.isActionable) return null;
		if (!canApprovePolicy(this.session.user)) return 'You have read-only access.';
		if (cr.status !== 'PENDING_APPROVAL') return `No action available: this change request is ${cr.status}.`;
		return 'Your approval permission does not cover this change request.';
	}

	fmt(amount: number): string {
		return this.detail ? formatMoney(amount, this.detail.currency) : String(amount);
	}

	/** One side of a diff row. Includes the description, so a description-only change is visible. */
	lineText(line?: LineItem): string {
		return line ? `${line.description}: ${line.quantity} × ${this.fmt(line.unitPrice)}` : '—';
	}

	async approve(): Promise<void> {
		if (!this.canApprove || this.submitting) return;
		await this.runAction('approve', (user, id, at) => this.api.approve(user, id, at));
	}

	async reject(): Promise<void> {
		this.rejectControl.markAsTouched();
		if (!this.canReject || this.submitting || this.rejectControl.invalid) return;
		const reason = this.rejectControl.value.trim();
		await this.runAction('reject', (user, id, at) => this.api.reject(user, id, at, reason));
	}

	/**
	 * Run one action. Callers check permission, status and validity first. A response is dropped if the
	 * user has moved to another CR; unlike a load, the request itself can't be cancelled.
	 */
	private async runAction(verb: string, call: (user: ReqUser, id: string, at: string) => Promise<CrDetail>): Promise<void> {
		const crId = this.detail.id;
		const seq = ++this.actionSeq;
		const isStale = () => seq !== this.actionSeq;
		this.submitting = true;
		this.actionError = undefined;
		try {
			const updated = await call(this.session.user, crId, this.now());
			this.changed.emit(crId); // even if stale: the list still shows this CR
			if (isStale()) return;
			this.state = { status: 'loaded', data: updated };
			this.rejectControl.reset('');
		} catch (err) {
			if (isStale()) {
				this.changed.emit(crId); // it may have gone through, and no Refresh will follow
				return;
			}
			this.actionsLocked = true;
			this.actionError = `Couldn't ${verb}: ${(err as Error).message}. It may have gone through. Refresh to see the current status.`;
		} finally {
			if (!isStale()) this.submitting = false;
		}
	}
}
