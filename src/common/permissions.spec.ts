import { CrDetail, ReqUser } from '../models/cr.models';
import { canApproveCr } from './permissions';

const user = (id: string, policies: string[], orgCode = 'org-alpha'): ReqUser => ({ id, orgCode, policies });

const cr = (overrides: Partial<CrDetail> = {}): CrDetail => ({
	id: 'CR-T',
	title: 'Test CR',
	status: 'PENDING_APPROVAL',
	orgCode: 'org-alpha',
	delta: 0,
	currency: 'USD',
	updatedAt: '2026-03-02T10:00:00.000Z',
	agreementId: 'AGR-T',
	baselineLineItems: [],
	proposedLineItems: [],
	baselineTotal: 0,
	newTotal: 0,
	audit: [
		{ action: 'SUBMIT', byUserId: 'sam', at: '2026-03-02T09:30:00.000Z' },
		{ action: 'CREATE', byUserId: 'alice', at: '2026-03-02T09:00:00.000Z' },
	],
	...overrides,
});

describe('canApproveCr', () => {
	it('org scope: allows any CR in the user org', () => {
		expect(canApproveCr(user('mona', ['cr_r_o', 'cr_a_o']), cr())).toBe(true);
	});

	it('org scope: denies a CR from another org', () => {
		expect(canApproveCr(user('bob', ['cr_a_o'], 'org-beta'), cr())).toBe(false);
	});

	it('user scope: allows the user who created the CR', () => {
		expect(canApproveCr(user('alice', ['cr_a_u']), cr())).toBe(true);
	});

	it('user scope: denies a user who touched the CR but did not create it', () => {
		expect(canApproveCr(user('sam', ['cr_a_u']), cr())).toBe(false);
	});

	it('user scope: denies when there is no CREATE entry to establish ownership', () => {
		expect(canApproveCr(user('alice', ['cr_a_u']), cr({ audit: [] }))).toBe(false);
	});

	it('user scope: denies the creator when the CR is in another org', () => {
		expect(canApproveCr(user('alice', ['cr_a_u'], 'org-beta'), cr())).toBe(false);
	});

	it('workspace scope: fails closed, even for the creator', () => {
		expect(canApproveCr(user('alice', ['cr_a_w']), cr())).toBe(false);
	});

	it('read-only, apply-only and empty policies never grant approval', () => {
		expect(canApproveCr(user('val', ['cr_r_o']), cr())).toBe(false);
		expect(canApproveCr(user('val', ['cr_x_o']), cr())).toBe(false);
		expect(canApproveCr(user('val', []), cr())).toBe(false);
	});

	it('denies when there is no user or no CR', () => {
		expect(canApproveCr(undefined, cr())).toBe(false);
		expect(canApproveCr(user('mona', ['cr_a_o']), null)).toBe(false);
	});
});
