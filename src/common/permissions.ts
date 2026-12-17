import { CrDetail, ReqUser } from '../models/cr.models';

/** Policy-string helpers. Policies are `cr_{action}_{scope}` (see README). */
export function hasPolicy(user: ReqUser, policy: string): boolean {
	return !!user && user.policies.includes(policy);
}

/** Any approve-scope policy. */
export function canApprovePolicy(user: ReqUser): boolean {
	return ['cr_a_u', 'cr_a_w', 'cr_a_o'].some((p) => hasPolicy(user, p));
}

/**
 * Whether the user's approve policies cover this specific CR. Says nothing about the CR's status.
 * Reject uses the same rule, because the policy convention has no separate reject action.
 */
export function canApproveCr(user: ReqUser, cr: CrDetail): boolean {
	if (!user || !cr || cr.orgCode !== user.orgCode) return false;
	if (hasPolicy(user, 'cr_a_o')) return true;
	if (hasPolicy(user, 'cr_a_u')) {
		// The model has no owner field, so the author of the CREATE audit entry stands in for it.
		const owner = cr.audit.find((e) => e.action === 'CREATE')?.byUserId;
		return !!owner && owner === user.id;
	}
	// cr_a_w: the model carries no workspace, so membership can't be verified. Fail closed.
	return false;
}
