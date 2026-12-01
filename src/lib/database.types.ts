import type { Permission } from '$lib/permissions';

export type Json =
	| string
	| number
	| boolean
	| null
	| { [key: string]: Json | undefined }
	| Json[];

export type TicketStatus =
	| 'new'
	| 'assigned'
	| 'in_progress'
	| 'waiting_on_requester'
	| 'resolved';

export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';
export type AccountStatus = 'pending' | 'active' | 'disabled';

export type NotificationType =
	| 'ticket.created'
	| 'ticket.replied'
	| 'ticket.assigned'
	| 'ticket.status_changed'
	| 'ticket.transferred'
	| 'ticket.resolved'
	| 'ticket.reopened';

export type AuditAction =
	| 'ticket.created'
	| 'ticket.assigned'
	| 'ticket.reassigned'
	| 'ticket.unassigned'
	| 'ticket.status_changed'
	| 'ticket.priority_changed'
	| 'ticket.transferred'
	| 'ticket.reopened'
	| 'department.created'
	| 'department.updated'
	| 'department.deleted'
	| 'category.created'
	| 'category.updated'
	| 'category.deleted'
	| 'role.created'
	| 'role.updated'
	| 'role.deleted'
	| 'staff.created'
	| 'staff.updated'
	| 'user.created'
	| 'user.updated'
	| 'user.activated'
	| 'directory.imported'
	| 'directory.deleted';

export type AuditEntityType =
	| 'ticket'
	| 'profile'
	| 'department'
	| 'category'
	| 'role'
	| 'directory';

export interface DashboardAgentStat {
	agent_id: string | null;
	agent_name: string;
	open_count: number;
	resolved_30d_count: number;
}

export interface DashboardDepartmentStat {
	department_id: string;
	department_name: string;
	department_code: string | null;
	open_count: number;
	new_count: number;
	resolved_30d_count: number;
}

export interface DashboardStats {
	open_total: number;
	by_status: {
		new: number;
		assigned: number;
		in_progress: number;
		waiting_on_requester: number;
	};
	resolved_30d: number;
	avg_resolution_seconds: number | null;
	per_agent: DashboardAgentStat[];
	per_department: DashboardDepartmentStat[];
}

export type Database = {
	public: {
		Tables: {
			departments: {
				Row: {
					id: string;
					name: string;
					code: string | null;
					description: string | null;
					is_active: boolean;
					sort_order: number;
					created_at: string;
					updated_at: string;
				};
				Insert: {
					id?: string;
					name: string;
					code?: string | null;
					description?: string | null;
					is_active?: boolean;
					sort_order?: number;
					created_at?: string;
					updated_at?: string;
				};
				Update: {
					id?: string;
					name?: string;
					code?: string | null;
					description?: string | null;
					is_active?: boolean;
					sort_order?: number;
					created_at?: string;
					updated_at?: string;
				};
				Relationships: [];
			};
			roles: {
				Row: {
					id: string;
					name: string;
					description: string | null;
					is_default: boolean;
					is_active: boolean;
					sort_order: number;
					created_at: string;
					updated_at: string;
				};
				Insert: {
					id?: string;
					name: string;
					description?: string | null;
					is_default?: boolean;
					is_active?: boolean;
					sort_order?: number;
					created_at?: string;
					updated_at?: string;
				};
				Update: {
					id?: string;
					name?: string;
					description?: string | null;
					is_default?: boolean;
					is_active?: boolean;
					sort_order?: number;
					created_at?: string;
					updated_at?: string;
				};
				Relationships: [];
			};
			role_permissions: {
				Row: {
					role_id: string;
					permission: Permission;
				};
				Insert: {
					role_id: string;
					permission: Permission;
				};
				Update: {
					role_id?: string;
					permission?: Permission;
				};
				Relationships: [
					{
						foreignKeyName: 'role_permissions_role_id_fkey';
						columns: ['role_id'];
						isOneToOne: false;
						referencedRelation: 'roles';
						referencedColumns: ['id'];
					}
				];
			};
			profiles: {
				Row: {
					id: string;
					full_name: string;
					external_id: string | null;
					contact_number: string | null;
					role_id: string;
					status: AccountStatus;
					must_change_password: boolean;
					created_at: string;
					updated_at: string;
				};
				Insert: {
					id: string;
					full_name: string;
					external_id?: string | null;
					contact_number?: string | null;
					role_id: string;
					status?: AccountStatus;
					must_change_password?: boolean;
					created_at?: string;
					updated_at?: string;
				};
				Update: {
					id?: string;
					full_name?: string;
					external_id?: string | null;
					contact_number?: string | null;
					role_id?: string;
					status?: AccountStatus;
					must_change_password?: boolean;
					created_at?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'profiles_role_id_fkey';
						columns: ['role_id'];
						isOneToOne: false;
						referencedRelation: 'roles';
						referencedColumns: ['id'];
					}
				];
			};
			user_departments: {
				Row: {
					user_id: string;
					department_id: string;
					created_at: string;
				};
				Insert: {
					user_id: string;
					department_id: string;
					created_at?: string;
				};
				Update: {
					user_id?: string;
					department_id?: string;
					created_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'user_departments_user_id_fkey';
						columns: ['user_id'];
						isOneToOne: false;
						referencedRelation: 'profiles';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'user_departments_department_id_fkey';
						columns: ['department_id'];
						isOneToOne: false;
						referencedRelation: 'departments';
						referencedColumns: ['id'];
					}
				];
			};
			account_directory: {
				Row: {
					id: string;
					external_id: string;
					full_name: string;
					claim_code_hash: string;
					default_role_id: string | null;
					default_department_id: string | null;
					claimed_by: string | null;
					claimed_at: string | null;
					created_at: string;
				};
				Insert: {
					id?: string;
					external_id: string;
					full_name: string;
					claim_code_hash: string;
					default_role_id?: string | null;
					default_department_id?: string | null;
					claimed_by?: string | null;
					claimed_at?: string | null;
					created_at?: string;
				};
				Update: {
					id?: string;
					external_id?: string;
					full_name?: string;
					claim_code_hash?: string;
					default_role_id?: string | null;
					default_department_id?: string | null;
					claimed_by?: string | null;
					claimed_at?: string | null;
					created_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'account_directory_default_role_id_fkey';
						columns: ['default_role_id'];
						isOneToOne: false;
						referencedRelation: 'roles';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'account_directory_default_department_id_fkey';
						columns: ['default_department_id'];
						isOneToOne: false;
						referencedRelation: 'departments';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'account_directory_claimed_by_fkey';
						columns: ['claimed_by'];
						isOneToOne: true;
						referencedRelation: 'profiles';
						referencedColumns: ['id'];
					}
				];
			};
			categories: {
				Row: {
					id: number;
					department_id: string;
					name: string;
					is_active: boolean;
					sort_order: number;
					created_at: string;
					updated_at: string;
				};
				Insert: {
					id?: never;
					department_id: string;
					name: string;
					is_active?: boolean;
					sort_order?: number;
					created_at?: string;
					updated_at?: string;
				};
				Update: {
					id?: never;
					department_id?: string;
					name?: string;
					is_active?: boolean;
					sort_order?: number;
					created_at?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'categories_department_id_fkey';
						columns: ['department_id'];
						isOneToOne: false;
						referencedRelation: 'departments';
						referencedColumns: ['id'];
					}
				];
			};
			tickets: {
				Row: {
					id: string;
					ref: string;
					requester_id: string | null;
					department_id: string;
					category_id: number;
					subject: string;
					description: string;
					status: TicketStatus;
					priority: TicketPriority;
					assignee_id: string | null;
					created_at: string;
					updated_at: string;
					resolved_at: string | null;
				};
				Insert: {
					id?: string;
					ref?: string;
					requester_id: string;
					department_id: string;
					category_id: number;
					subject: string;
					description: string;
					status?: TicketStatus;
					priority?: TicketPriority;
					assignee_id?: string | null;
					created_at?: string;
					updated_at?: string;
					resolved_at?: string | null;
				};
				Update: {
					id?: string;
					ref?: string;
					requester_id?: string | null;
					department_id?: string;
					category_id?: number;
					subject?: string;
					description?: string;
					status?: TicketStatus;
					priority?: TicketPriority;
					assignee_id?: string | null;
					created_at?: string;
					updated_at?: string;
					resolved_at?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: 'tickets_requester_id_fkey';
						columns: ['requester_id'];
						isOneToOne: false;
						referencedRelation: 'profiles';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'tickets_department_id_fkey';
						columns: ['department_id'];
						isOneToOne: false;
						referencedRelation: 'departments';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'tickets_category_id_fkey';
						columns: ['category_id'];
						isOneToOne: false;
						referencedRelation: 'categories';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'tickets_assignee_id_fkey';
						columns: ['assignee_id'];
						isOneToOne: false;
						referencedRelation: 'profiles';
						referencedColumns: ['id'];
					}
				];
			};
			ticket_messages: {
				Row: {
					id: string;
					ticket_id: string;
					author_id: string | null;
					body: string;
					is_internal: boolean;
					created_at: string;
				};
				Insert: {
					id?: string;
					ticket_id: string;
					author_id?: string | null;
					body: string;
					is_internal?: boolean;
					created_at?: string;
				};
				Update: {
					id?: string;
					ticket_id?: string;
					author_id?: string | null;
					body?: string;
					is_internal?: boolean;
					created_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'ticket_messages_ticket_id_fkey';
						columns: ['ticket_id'];
						isOneToOne: false;
						referencedRelation: 'tickets';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'ticket_messages_author_id_fkey';
						columns: ['author_id'];
						isOneToOne: false;
						referencedRelation: 'profiles';
						referencedColumns: ['id'];
					}
				];
			};
			ticket_attachments: {
				Row: {
					id: string;
					ticket_id: string;
					storage_path: string;
					mime_type: 'image/jpeg' | 'image/png' | 'image/webp';
					size_bytes: number;
					uploaded_by: string | null;
					created_at: string;
				};
				Insert: {
					id?: string;
					ticket_id: string;
					storage_path: string;
					mime_type: 'image/jpeg' | 'image/png' | 'image/webp';
					size_bytes: number;
					uploaded_by?: string | null;
					created_at?: string;
				};
				Update: {
					id?: string;
					ticket_id?: string;
					storage_path?: string;
					mime_type?: 'image/jpeg' | 'image/png' | 'image/webp';
					size_bytes?: number;
					uploaded_by?: string | null;
					created_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'ticket_attachments_ticket_id_fkey';
						columns: ['ticket_id'];
						isOneToOne: false;
						referencedRelation: 'tickets';
						referencedColumns: ['id'];
					}
				];
			};
			notifications: {
				Row: {
					id: string;
					user_id: string;
					ticket_id: string | null;
					type: NotificationType;
					title: string;
					body: string;
					is_read: boolean;
					created_at: string;
				};
				Insert: {
					id?: string;
					user_id: string;
					ticket_id?: string | null;
					type: NotificationType;
					title: string;
					body: string;
					is_read?: boolean;
					created_at?: string;
				};
				Update: {
					id?: string;
					user_id?: string;
					ticket_id?: string | null;
					type?: NotificationType;
					title?: string;
					body?: string;
					is_read?: boolean;
					created_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'notifications_user_id_fkey';
						columns: ['user_id'];
						isOneToOne: false;
						referencedRelation: 'profiles';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'notifications_ticket_id_fkey';
						columns: ['ticket_id'];
						isOneToOne: false;
						referencedRelation: 'tickets';
						referencedColumns: ['id'];
					}
				];
			};
			rate_limits: {
				Row: {
					key: string;
					window_start: string;
					count: number;
				};
				Insert: {
					key: string;
					window_start: string;
					count?: number;
				};
				Update: {
					key?: string;
					window_start?: string;
					count?: number;
				};
				Relationships: [];
			};
			audit_logs: {
				Row: {
					id: string;
					actor_id: string | null;
					actor_name: string;
					action: AuditAction;
					entity_type: AuditEntityType;
					entity_id: string;
					entity_label: string;
					summary: string;
					metadata: Json;
					created_at: string;
				};
				Insert: {
					id?: string;
					actor_id?: string | null;
					actor_name: string;
					action: AuditAction;
					entity_type: AuditEntityType;
					entity_id: string;
					entity_label: string;
					summary: string;
					metadata?: Json;
					created_at?: string;
				};
				Update: {
					id?: never;
					actor_id?: never;
					actor_name?: never;
					action?: never;
					entity_type?: never;
					entity_id?: never;
					entity_label?: never;
					summary?: never;
					metadata?: never;
					created_at?: never;
				};
				Relationships: [
					{
						foreignKeyName: 'audit_logs_actor_id_fkey';
						columns: ['actor_id'];
						isOneToOne: false;
						referencedRelation: 'profiles';
						referencedColumns: ['id'];
					}
				];
			};
		};
		Views: Record<string, never>;
		Functions: {
			health_check: {
				Args: Record<PropertyKey, never>;
				Returns: boolean;
			};
			is_active_user: {
				Args: Record<PropertyKey, never>;
				Returns: boolean;
			};
			has_permission: {
				Args: {
					p_perm: string;
				};
				Returns: boolean;
			};
			my_department_ids: {
				Args: Record<PropertyKey, never>;
				Returns: string[];
			};
			is_ticket_staff: {
				Args: {
					p_ticket_id: string;
				};
				Returns: boolean;
			};
			can_view_ticket: {
				Args: {
					p_ticket_id: string;
				};
				Returns: boolean;
			};
			can_handle_ticket: {
				Args: {
					p_ticket_id: string;
				};
				Returns: boolean;
			};
			user_has_permission: {
				Args: {
					p_user_id: string;
					p_perm: string;
				};
				Returns: boolean;
			};
			check_rate_limit: {
				Args: {
					p_key: string;
					p_limit: number;
				};
				Returns: boolean;
			};
			dashboard_stats: {
				Args: {
					p_department_id?: string | null;
				};
				Returns: Json;
			};
		};
		Enums: Record<string, never>;
		CompositeTypes: Record<string, never>;
	};
};
