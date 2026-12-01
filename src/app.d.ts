import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import type { AccountStatus, Database } from '$lib/database.types';
import type { Permission } from '$lib/permissions';

export interface UserDepartmentSummary {
	id: string;
	name: string;
	code: string | null;
}

export interface ActiveProfile {
	id: string;
	full_name: string;
	external_id: string | null;
	contact_number: string | null;
	role_id: string;
	role_name: string;
	status: AccountStatus;
	must_change_password: boolean;
	permissions: Permission[];
	departmentIds: string[];
	departments: UserDepartmentSummary[];
}

declare global {
	namespace App {
		interface Locals {
			supabase: SupabaseClient<Database>;
			safeGetSession: () => Promise<{ session: Session | null; user: User | null }>;
			user: User | null;
			profile: ActiveProfile | null;
		}
	}
}

export {};
