/**
 * Role definitions (BR-109) and in-app grant editing (BR-265). Zod schemas only, matching
 * docs/openapi.yaml `listRoles`, `getRole`, `updateRolePermissions`, `resetRolePermissions`,
 * `RoleDefinition`, `RolePermissionGrant`, `RoleGrantOverride` and `UpdateRolePermissionsRequest`.
 */
import { z } from 'zod';

export const roleCodeParams = z.object({ code: z.string().trim().min(1).max(64) }).strict();

/** Every ScopeLevel, `none` included: the value a grant can be set to (BR-265). */
export const grantScope = z.enum(['all', 'own', 'view', 'conditional', 'none']);
export type GrantScope = z.infer<typeof grantScope>;

export const rolePermissionGrant = z.object({
  code: z.string(),
  module: z.string(),
  description: z.string(),
  scope: z.enum(['all', 'own', 'view', 'conditional']),
  predicate: z.string().nullable(),
  /** BR-265: true when this scope was set in-app and differs from docs/rbac.json. */
  isOverride: z.boolean(),
  /** BR-265: the docs/rbac.json grant (what "reset to default" restores). */
  defaultScope: grantScope,
});
export type RolePermissionGrant = z.infer<typeof rolePermissionGrant>;

/** BR-265: one in-app override, removals (`scope: none`) included. */
export const roleGrantOverride = z.object({
  permissionCode: z.string(),
  scope: grantScope,
  defaultScope: grantScope,
  updatedBy: z.string().uuid().nullable(),
  updatedAt: z.string().datetime({ offset: true }).nullable(),
});
export type RoleGrantOverride = z.infer<typeof roleGrantOverride>;

export const roleDefinition = z.object({
  code: z.string(),
  name: z.string(),
  level: z.number().int().min(1),
  scopeDimension: z.enum(['warehouse_id', 'zone_id', 'farmer_id', 'customer_id']).nullable(),
  summary: z.string().nullable(),
  permissions: z.array(rolePermissionGrant),
  /** BR-265: false for the locked roles (SUPER_ADMIN, FARMER, CUSTOMER). */
  editable: z.boolean(),
  /** BR-265: every in-app override of this role, ordered by permission code. */
  overrides: z.array(roleGrantOverride),
});
export type RoleDefinition = z.infer<typeof roleDefinition>;

export const roleListResponse = z.object({ items: z.array(roleDefinition) });
export type RoleListResponse = z.infer<typeof roleListResponse>;

/**
 * BR-265 `PUT /roles/{code}/permissions`: a PATCH-style list of grants to set. Permissions not
 * listed are left as they are. Setting a permission to its rbac.json default clears its override.
 * At most one entry per permission code. The upper bound is the size of the permission catalogue
 * with headroom, not a business threshold.
 */
export const updateRolePermissionsBody = z
  .object({
    grants: z
      .array(
        z
          .object({
            permissionCode: z.string().trim().min(1).max(128),
            scope: grantScope,
          })
          .strict(),
      )
      .min(1)
      .max(1000)
      .superRefine((grants, ctx) => {
        const seen = new Set<string>();
        grants.forEach((grant, index) => {
          if (seen.has(grant.permissionCode)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: [index, 'permissionCode'],
              message: 'Each permission may appear only once.',
            });
          }
          seen.add(grant.permissionCode);
        });
      }),
  })
  .strict();
export type UpdateRolePermissionsBody = z.infer<typeof updateRolePermissionsBody>;
