const ORG_WIDE_ROLES = ['SYSTEM_ADMINISTRATOR', 'EXECUTIVE', 'HR_OFFICER'];
const SELF_SCOPED_ROLES = ['EMPLOYEE', 'OFFICER', 'ASSISTANT'];

export const isOrgWideRole = (role: string) => ORG_WIDE_ROLES.includes(role);
export const isSelfScopedRole = (role: string) => SELF_SCOPED_ROLES.includes(role);
