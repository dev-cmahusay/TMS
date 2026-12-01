-- 0009_general_multi_department_redesign.sql
-- Transforms the IT-only help desk into a general, multi-department,
-- account-based, admin-configurable Ticket Management System (TMS).

-- ============================================================================
-- 1. Drop legacy RLS policies, functions, and triggers that depend on old columns
-- ============================================================================

drop policy if exists profiles_staff_select on public.profiles;
drop policy if exists profiles_admin_update on public.profiles;
drop policy if exists categories_public_select on public.categories;
drop policy if exists categories_staff_select on public.categories;
drop policy if exists categories_admin_insert on public.categories;
drop policy if exists categories_admin_update on public.categories;
drop policy if exists tickets_staff_select on public.tickets;
drop policy if exists tickets_staff_update on public.tickets;
drop policy if exists ticket_messages_staff_select on public.ticket_messages;
drop policy if exists ticket_messages_staff_insert on public.ticket_messages;
drop policy if exists ticket_attachments_staff_select on public.ticket_attachments;
drop policy if exists audit_logs_admin_select on public.audit_logs;
drop policy if exists audit_logs_ticket_staff_select on public.audit_logs;
drop policy if exists audit_logs_staff_insert on public.audit_logs;
drop policy if exists ticket_attachments_storage_staff_select on storage.objects;

drop trigger if exists profiles_protect_self_trg on public.profiles;
drop trigger if exists tickets_before_update_trg on public.tickets;
drop function if exists public.profiles_protect_self();
drop function if exists public.dashboard_stats();
drop function if exists public.is_staff();
drop function if exists public.is_admin();

revoke select on table public.categories from anon;

-- ============================================================================
-- 2. New configurable core tables: departments, roles, role_permissions
-- ============================================================================

create table public.departments (
	id uuid primary key default gen_random_uuid(),
	name text not null check (char_length(trim(name)) between 2 and 80),
	code text null check (
		code is null
		or (char_length(trim(code)) between 2 and 16 and trim(code) ~ '^[A-Za-z0-9_-]+$')
	),
	description text null check (description is null or char_length(trim(description)) <= 300),
	is_active boolean not null default true,
	sort_order integer not null default 0,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);

create unique index departments_name_lower_uq on public.departments (lower(trim(name)));
create unique index departments_code_lower_uq on public.departments (lower(trim(code))) where code is not null;

create table public.roles (
	id uuid primary key default gen_random_uuid(),
	name text not null check (char_length(trim(name)) between 2 and 60),
	description text null check (description is null or char_length(trim(description)) <= 300),
	is_default boolean not null default false,
	is_active boolean not null default true,
	sort_order integer not null default 0,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);

create unique index roles_name_lower_uq on public.roles (lower(trim(name)));
create unique index roles_single_default_uq on public.roles (is_default) where is_default = true;

create table public.role_permissions (
	role_id uuid not null references public.roles(id) on delete cascade,
	permission text not null check (
		permission in (
			'tickets.create',
			'tickets.view_department',
			'tickets.view_all',
			'tickets.handle',
			'tickets.assign',
			'tickets.transfer',
			'dashboard.view',
			'admin.departments',
			'admin.categories',
			'admin.roles',
			'admin.users',
			'admin.audit'
		)
	),
	primary key (role_id, permission)
);

create index role_permissions_perm_idx on public.role_permissions (permission, role_id);

-- ============================================================================
-- 3. Seed starter configurable roles (editable & removable in admin UI)
-- ============================================================================

do $$
declare
	v_requester_id uuid;
	v_staff_id uuid;
	v_head_id uuid;
	v_admin_id uuid;
begin
	if not exists (select 1 from public.roles) then
		insert into public.roles (name, description, is_default, is_active, sort_order)
		values ('Requester', 'Submit tickets to any active department and communicate on own requests.', true, true, 10)
		returning id into v_requester_id;

		insert into public.roles (name, description, is_default, is_active, sort_order)
		values ('Department Staff', 'Handle tickets routed to assigned department(s) and submit own requests.', false, true, 20)
		returning id into v_staff_id;

		insert into public.roles (name, description, is_default, is_active, sort_order)
		values ('Department Head', 'Manage department queue, assign tickets, and transfer misrouted tickets.', false, true, 30)
		returning id into v_head_id;

		insert into public.roles (name, description, is_default, is_active, sort_order)
		values ('System Admin', 'Full configuration of departments, categories, roles, users, and cross-department oversight.', false, true, 40)
		returning id into v_admin_id;

		insert into public.role_permissions (role_id, permission) values
			(v_requester_id, 'tickets.create'),

			(v_staff_id, 'tickets.create'),
			(v_staff_id, 'tickets.view_department'),
			(v_staff_id, 'tickets.handle'),
			(v_staff_id, 'dashboard.view'),

			(v_head_id, 'tickets.create'),
			(v_head_id, 'tickets.view_department'),
			(v_head_id, 'tickets.handle'),
			(v_head_id, 'tickets.assign'),
			(v_head_id, 'tickets.transfer'),
			(v_head_id, 'dashboard.view'),

			(v_admin_id, 'tickets.create'),
			(v_admin_id, 'tickets.view_department'),
			(v_admin_id, 'tickets.view_all'),
			(v_admin_id, 'tickets.handle'),
			(v_admin_id, 'tickets.assign'),
			(v_admin_id, 'tickets.transfer'),
			(v_admin_id, 'dashboard.view'),
			(v_admin_id, 'admin.departments'),
			(v_admin_id, 'admin.categories'),
			(v_admin_id, 'admin.roles'),
			(v_admin_id, 'admin.users'),
			(v_admin_id, 'admin.audit');
	end if;
end $$;

-- ============================================================================
-- 4. Update profiles & add user_departments + account_directory
-- ============================================================================

alter table public.profiles
	add column role_id uuid null references public.roles(id) on delete restrict,
	add column external_id text null check (
		external_id is null
		or (char_length(trim(external_id)) between 2 and 64 and trim(external_id) ~ '^[A-Za-z0-9._-]+$')
	),
	add column contact_number text null check (
		contact_number is null
		or contact_number ~ '^[0-9+()\-\s]{7,20}$'
	),
	add column status text not null default 'active' check (status in ('pending', 'active', 'disabled')),
	add column must_change_password boolean not null default false,
	add column updated_at timestamptz not null default now();

-- Backfill existing profiles from legacy role/is_active columns
update public.profiles p
set
	role_id = case
		when p.role = 'admin' then (select id from public.roles where lower(name) = 'system admin' limit 1)
		else (select id from public.roles where lower(name) = 'department staff' limit 1)
	end,
	status = case when p.is_active then 'active' else 'disabled' end
where p.role_id is null;

alter table public.profiles
	alter column role_id set not null,
	drop column role,
	drop column is_active;

create unique index profiles_external_id_lower_uq
	on public.profiles (lower(trim(external_id)))
	where external_id is not null;

create index profiles_role_id_idx on public.profiles (role_id);
create index profiles_status_idx on public.profiles (status);

create table public.user_departments (
	user_id uuid not null references public.profiles(id) on delete cascade,
	department_id uuid not null references public.departments(id) on delete restrict,
	created_at timestamptz not null default now(),
	primary key (user_id, department_id)
);

create index user_departments_dept_user_idx on public.user_departments (department_id, user_id);

-- Pre-approved ID roster for self-activation (/activate)
create table public.account_directory (
	id uuid primary key default gen_random_uuid(),
	external_id text not null check (
		char_length(trim(external_id)) between 2 and 64
		and trim(external_id) ~ '^[A-Za-z0-9._-]+$'
	),
	full_name text not null check (char_length(trim(full_name)) between 2 and 100),
	claim_code_hash text not null check (char_length(claim_code_hash) = 64),
	default_role_id uuid null references public.roles(id) on delete set null,
	default_department_id uuid null references public.departments(id) on delete set null,
	claimed_by uuid null unique references public.profiles(id) on delete set null,
	claimed_at timestamptz null,
	created_at timestamptz not null default now()
);

create unique index account_directory_external_id_lower_uq
	on public.account_directory (lower(trim(external_id)));

-- ============================================================================
-- 5. Update categories (department-scoped) and tickets (department + requester)
-- ============================================================================

alter table public.categories
	add column department_id uuid null references public.departments(id) on delete restrict;

-- If legacy categories or tickets exist, create a default migration department
do $$
declare
	v_default_dept_id uuid;
begin
	if exists (select 1 from public.categories where department_id is null)
		or exists (select 1 from public.tickets)
	then
		select id into v_default_dept_id
		from public.departments
		order by sort_order asc, created_at asc
		limit 1;

		if v_default_dept_id is null then
			insert into public.departments (name, code, description, is_active, sort_order)
			values ('IT Support', 'IT', 'Migrated default department (editable in Admin).', true, 10)
			returning id into v_default_dept_id;
		end if;

		update public.categories
		set department_id = v_default_dept_id
		where department_id is null;

		-- Assign existing Department Staff profiles to the migrated department so they keep queue access
		insert into public.user_departments (user_id, department_id)
		select p.id, v_default_dept_id
		from public.profiles p
		join public.role_permissions rp on rp.role_id = p.role_id
		where rp.permission = 'tickets.view_department'
		on conflict do nothing;
	end if;
end $$;

alter table public.categories
	alter column department_id set not null;

drop index if exists public.categories_name_lower_uq;
create unique index categories_dept_name_lower_uq
	on public.categories (department_id, lower(trim(name)));

alter table public.categories
	add constraint categories_dept_id_uq unique (department_id, id);

create index categories_dept_sort_idx on public.categories (department_id, sort_order, name);

-- Update tickets table
alter table public.tickets
	add column requester_id uuid null references public.profiles(id) on delete restrict,
	add column department_id uuid null references public.departments(id) on delete restrict,
	add column subject text null;

update public.tickets t
set
	department_id = c.department_id,
	subject = coalesce(nullif(left(trim(regexp_replace(t.description, E'[\r\n]+', ' ', 'g')), 120), ''), 'Support Request')
from public.categories c
where t.category_id = c.id
	and (t.department_id is null or t.subject is null);

alter table public.tickets drop constraint if exists tickets_status_check;

update public.tickets
set status = 'waiting_on_requester'
where status = 'waiting_on_customer';

alter table public.tickets
	add constraint tickets_status_check check (
		status in ('new', 'assigned', 'in_progress', 'waiting_on_requester', 'resolved')
	),
	alter column department_id set not null,
	alter column subject set not null,
	add constraint tickets_subject_len_ck check (char_length(trim(subject)) between 3 and 150),
	add constraint tickets_requester_required_ck check (requester_id is not null) not valid,
	add constraint tickets_dept_category_fkey foreign key (department_id, category_id)
		references public.categories (department_id, id) on delete restrict,
	drop column customer_name,
	drop column customer_email,
	drop column customer_phone;

create index tickets_dept_status_created_idx on public.tickets (department_id, status, created_at desc);
create index tickets_requester_created_idx on public.tickets (requester_id, created_at desc);

-- ============================================================================
-- 6. Update ticket_messages, ticket_attachments, notifications, audit_logs
-- ============================================================================

alter table public.ticket_messages
	drop constraint if exists messages_email_status_ck,
	drop column if exists email_status;

alter table public.ticket_attachments
	add column uploaded_by uuid null references public.profiles(id) on delete set null;

create table public.notifications (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null references public.profiles(id) on delete cascade,
	ticket_id uuid null references public.tickets(id) on delete cascade,
	type text not null check (
		type in (
			'ticket.created',
			'ticket.replied',
			'ticket.assigned',
			'ticket.status_changed',
			'ticket.transferred',
			'ticket.resolved',
			'ticket.reopened'
		)
	),
	title text not null check (char_length(trim(title)) between 1 and 150),
	body text not null check (char_length(trim(body)) between 1 and 500),
	is_read boolean not null default false,
	created_at timestamptz not null default now()
);

create index notifications_user_unread_idx on public.notifications (user_id, is_read, created_at desc);
create index notifications_ticket_idx on public.notifications (ticket_id) where ticket_id is not null;

-- Expand audit_logs checks
alter table public.audit_logs
	drop constraint if exists audit_logs_action_check,
	drop constraint if exists audit_logs_entity_type_check;

alter table public.audit_logs
	add constraint audit_logs_action_check check (
		action in (
			'ticket.created',
			'ticket.assigned',
			'ticket.reassigned',
			'ticket.unassigned',
			'ticket.status_changed',
			'ticket.priority_changed',
			'ticket.transferred',
			'ticket.reopened',
			'department.created',
			'department.updated',
			'department.deleted',
			'category.created',
			'category.updated',
			'category.deleted',
			'role.created',
			'role.updated',
			'role.deleted',
			'staff.created',
			'staff.updated',
			'user.created',
			'user.updated',
			'user.activated',
			'directory.imported',
			'directory.deleted'
		)
	),
	add constraint audit_logs_entity_type_check check (
		entity_type in ('ticket', 'profile', 'department', 'category', 'role', 'directory')
	);

-- ============================================================================
-- 7. Security helper functions (permission-based, zero hardcoded role names)
-- ============================================================================

create or replace function public.health_check()
returns boolean
language sql
stable
set search_path = public
as $$
	select true;
$$;

create or replace function public.is_active_user()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
	select exists (
		select 1
		from public.profiles
		where id = auth.uid()
			and status = 'active'
	);
$$;

create or replace function public.has_permission(p_perm text)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
	select exists (
		select 1
		from public.profiles p
		join public.roles r on r.id = p.role_id and r.is_active = true
		join public.role_permissions rp on rp.role_id = r.id
		where p.id = auth.uid()
			and p.status = 'active'
			and rp.permission = p_perm
	);
$$;

create or replace function public.my_department_ids()
returns setof uuid
language sql
security definer
stable
set search_path = public
as $$
	select ud.department_id
	from public.user_departments ud
	join public.profiles p on p.id = ud.user_id
	where ud.user_id = auth.uid()
		and p.status = 'active';
$$;

create or replace function public.is_ticket_staff(p_ticket_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
	select exists (
		select 1
		from public.tickets t
		where t.id = p_ticket_id
			and (
				public.has_permission('tickets.view_all')
				or (
					public.has_permission('tickets.view_department')
					and exists (
						select 1
						from public.user_departments ud
						where ud.user_id = auth.uid()
							and ud.department_id = t.department_id
					)
				)
			)
	);
$$;

create or replace function public.can_view_ticket(p_ticket_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
	select public.is_active_user()
		and exists (
			select 1
			from public.tickets t
			where t.id = p_ticket_id
				and (
					t.requester_id = auth.uid()
					or public.is_ticket_staff(p_ticket_id)
				)
		);
$$;

create or replace function public.can_handle_ticket(p_ticket_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
	select public.has_permission('tickets.handle')
		and public.is_ticket_staff(p_ticket_id);
$$;

create or replace function public.user_has_permission(p_user_id uuid, p_perm text)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
	select exists (
		select 1
		from public.profiles p
		join public.roles r on r.id = p.role_id and r.is_active = true
		join public.role_permissions rp on rp.role_id = r.id
		where p.id = p_user_id
			and p.status = 'active'
			and rp.permission = p_perm
	);
$$;

-- ============================================================================
-- 8. Triggers & Integrity Guards
-- ============================================================================

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
	new.updated_at := now();
	return new;
end;
$$;

drop trigger if exists departments_before_update_trg on public.departments;
create trigger departments_before_update_trg
	before update on public.departments
	for each row execute function public.touch_updated_at();

drop trigger if exists roles_before_update_trg on public.roles;
create trigger roles_before_update_trg
	before update on public.roles
	for each row execute function public.touch_updated_at();

create or replace function public.categories_before_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
	new.updated_at := now();
	return new;
end;
$$;

-- Auto-create profile for new auth.users using the configured default role
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
	v_name text;
	v_role_id uuid;
	v_external_id text;
begin
	v_name := trim(coalesce(
		new.raw_user_meta_data ->> 'full_name',
		split_part(coalesce(new.email, 'User'), '@', 1)
	));
	if char_length(v_name) < 2 then
		v_name := 'User Account';
	end if;

	v_external_id := nullif(trim(coalesce(new.raw_user_meta_data ->> 'external_id', '')), '');

	if (new.raw_user_meta_data ->> 'role_id') is not null then
		begin
			v_role_id := (new.raw_user_meta_data ->> 'role_id')::uuid;
		exception when others then
			v_role_id := null;
		end;
	end if;

	if v_role_id is null or not exists (select 1 from public.roles where id = v_role_id) then
		select id into v_role_id
		from public.roles
		where is_default = true and is_active = true
		limit 1;
	end if;

	if v_role_id is null then
		select id into v_role_id
		from public.roles
		where is_active = true
		order by sort_order asc, created_at asc
		limit 1;
	end if;

	insert into public.profiles (id, full_name, external_id, role_id, status)
	values (new.id, left(v_name, 100), v_external_id, v_role_id, 'active')
	on conflict (id) do nothing;

	return new;
end;
$$;

-- Prevent self-lockout and last-admin lockout on profiles
create or replace function public.profiles_before_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
	v_had_admin_roles boolean;
	v_will_have_admin_roles boolean;
	v_had_admin_users boolean;
	v_will_have_admin_users boolean;
begin
	if auth.uid() is not null and new.id = auth.uid() then
		if new.role_id is distinct from old.role_id or new.status is distinct from old.status then
			raise exception 'You cannot change your own role or disable your own account.';
		end if;
	end if;

	if new.role_id is distinct from old.role_id or new.status is distinct from old.status then
		v_had_admin_roles := old.status = 'active' and exists (
			select 1 from public.role_permissions where role_id = old.role_id and permission = 'admin.roles'
		);
		v_will_have_admin_roles := new.status = 'active' and exists (
			select 1 from public.role_permissions where role_id = new.role_id and permission = 'admin.roles'
		);

		if v_had_admin_roles and not v_will_have_admin_roles then
			if not exists (
				select 1
				from public.profiles p
				join public.role_permissions rp on rp.role_id = p.role_id
				where p.id <> old.id
					and p.status = 'active'
					and rp.permission = 'admin.roles'
			) then
				raise exception 'Keep at least one active user with role management access.';
			end if;
		end if;

		v_had_admin_users := old.status = 'active' and exists (
			select 1 from public.role_permissions where role_id = old.role_id and permission = 'admin.users'
		);
		v_will_have_admin_users := new.status = 'active' and exists (
			select 1 from public.role_permissions where role_id = new.role_id and permission = 'admin.users'
		);

		if v_had_admin_users and not v_will_have_admin_users then
			if not exists (
				select 1
				from public.profiles p
				join public.role_permissions rp on rp.role_id = p.role_id
				where p.id <> old.id
					and p.status = 'active'
					and rp.permission = 'admin.users'
			) then
				raise exception 'Keep at least one active user with user management access.';
			end if;
		end if;
	end if;

	new.updated_at := now();
	return new;
end;
$$;

drop trigger if exists profiles_before_update_trg on public.profiles;
create trigger profiles_before_update_trg
	before update on public.profiles
	for each row execute function public.profiles_before_update();

-- Prevent stripping admin.roles or admin.users from the last active admin via role_permissions
create or replace function public.role_permissions_before_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
	if old.permission in ('admin.roles', 'admin.users') then
		if not exists (
			select 1
			from public.profiles p
			join public.role_permissions rp on rp.role_id = p.role_id
			where p.status = 'active'
				and rp.permission = old.permission
				and not (rp.role_id = old.role_id and rp.permission = old.permission)
		) then
			raise exception 'At least one active user must keep % permission.', old.permission;
		end if;
	end if;
	return old;
end;
$$;

drop trigger if exists role_permissions_before_delete_trg on public.role_permissions;
create trigger role_permissions_before_delete_trg
	before delete on public.role_permissions
	for each row execute function public.role_permissions_before_delete();

-- Ticket workflow, permission, department transfer, and requester self-service guards
create or replace function public.tickets_before_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
	v_allowed boolean := false;
	v_is_handler boolean := false;
	v_can_assign boolean := false;
	v_can_transfer boolean := false;
begin
	if auth.uid() is not null then
		v_is_handler := public.has_permission('tickets.handle')
			and (
				public.has_permission('tickets.view_all')
				or exists (
					select 1
					from public.user_departments ud
					where ud.user_id = auth.uid()
						and ud.department_id = old.department_id
				)
			);
		v_can_assign := v_is_handler and public.has_permission('tickets.assign');
		v_can_transfer := v_is_handler and public.has_permission('tickets.transfer');

		-- Requester-only update path (when user is NOT a handler for this ticket's department)
		if not v_is_handler then
			if old.requester_id is distinct from auth.uid() then
				raise exception 'You do not have permission to update this ticket.';
			end if;

			-- Requesters cannot change metadata, department, category, priority, or assignee
			if new.department_id is distinct from old.department_id
				or new.category_id is distinct from old.category_id
				or new.priority is distinct from old.priority
				or new.assignee_id is distinct from old.assignee_id
				or new.subject is distinct from old.subject
				or new.description is distinct from old.description
				or new.requester_id is distinct from old.requester_id
			then
				raise exception 'Requesters can only reply or reopen resolved tickets.';
			end if;

			if not (
				(old.status = 'waiting_on_requester' and new.status = 'in_progress')
				or (old.status = 'resolved' and new.status = 'in_progress')
			) then
				raise exception 'Requesters cannot change ticket status to %.', new.status;
			end if;
		else
			-- Handler path: check transfer permission if department changed
			if new.department_id is distinct from old.department_id then
				if not v_can_transfer then
					raise exception 'You do not have permission to transfer tickets to another department.';
				end if;
				if old.status = 'resolved' then
					raise exception 'Reopen the ticket before transferring it to another department.';
				end if;
				-- Transfer always resets assignment and status to new in the receiving department
				new.assignee_id := null;
				new.status := 'new';
			end if;

			-- Resolved assignee lock
			if old.status = 'resolved' and new.status = 'resolved' and new.assignee_id is distinct from old.assignee_id then
				raise exception 'Reopen the ticket to change the assignee.';
			end if;

			-- Assignment permission guard (skip if reset by transfer)
			if new.department_id is not distinct from old.department_id and not v_can_assign then
				if old.assignee_id is not null and new.assignee_id is distinct from old.assignee_id then
					raise exception 'You do not have permission to reassign or unassign tickets.';
				end if;
				if old.assignee_id is null
					and new.assignee_id is not null
					and new.assignee_id is distinct from auth.uid()
				then
					raise exception 'You can only claim unassigned tickets for yourself.';
				end if;
			end if;
		end if;
	end if;

	-- Ensure assignee (when set) is active and belongs to the ticket's department (or has view_all)
	if new.assignee_id is not null and new.assignee_id is distinct from old.assignee_id then
		if not exists (
			select 1
			from public.profiles p
			where p.id = new.assignee_id
				and p.status = 'active'
				and (
					public.user_has_permission(p.id, 'tickets.view_all')
					or (
						public.user_has_permission(p.id, 'tickets.handle')
						and exists (
							select 1
							from public.user_departments ud
							where ud.user_id = p.id
								and ud.department_id = new.department_id
						)
					)
				)
		) then
			raise exception 'Selected assignee is not an active handler in this department.';
		end if;
	end if;

	-- Validate status transitions
	if new.status is distinct from old.status then
		v_allowed := case old.status
			when 'new' then new.status in ('assigned', 'in_progress', 'waiting_on_requester', 'resolved')
			when 'assigned' then new.status in ('new', 'in_progress', 'waiting_on_requester', 'resolved')
			when 'in_progress' then new.status in ('new', 'assigned', 'waiting_on_requester', 'resolved')
			when 'waiting_on_requester' then new.status in ('new', 'in_progress', 'resolved')
			when 'resolved' then new.status in ('in_progress')
			else false
		end;

		if not v_allowed then
			raise exception 'Disallowed status transition from % to %.', old.status, new.status;
		end if;

		if new.status = 'resolved' then
			new.resolved_at := now();
		elsif old.status = 'resolved' then
			new.resolved_at := null;
		end if;
	end if;

	new.updated_at := now();
	return new;
end;
$$;

drop trigger if exists tickets_before_update_trg on public.tickets;
create trigger tickets_before_update_trg
	before update on public.tickets
	for each row execute function public.tickets_before_update();

-- Prevent users from modifying anything other than is_read on their notifications
create or replace function public.notifications_before_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
	if auth.uid() is not null then
		if new.user_id is distinct from old.user_id
			or new.ticket_id is distinct from old.ticket_id
			or new.type is distinct from old.type
			or new.title is distinct from old.title
			or new.body is distinct from old.body
			or new.created_at is distinct from old.created_at
		then
			raise exception 'Only read status can be updated on notifications.';
		end if;
	end if;
	return new;
end;
$$;

drop trigger if exists notifications_before_update_trg on public.notifications;
create trigger notifications_before_update_trg
	before update on public.notifications
	for each row execute function public.notifications_before_update();

-- ============================================================================
-- 9. Department-scoped Dashboard Stats RPC (SECURITY INVOKER so RLS applies)
-- ============================================================================

create or replace function public.dashboard_stats(p_department_id uuid default null)
returns jsonb
language sql
security invoker
stable
set search_path = public
as $$
	with visible_tickets as (
		select t.*
		from public.tickets t
		where (
			public.has_permission('tickets.view_all')
			or (
				public.has_permission('tickets.view_department')
				and t.department_id in (select public.my_department_ids())
			)
		)
		and (p_department_id is null or t.department_id = p_department_id)
	),
	status_counts as (
		select
			count(*) filter (where status <> 'resolved')::integer as open_total,
			count(*) filter (where status = 'new')::integer as new_count,
			count(*) filter (where status = 'assigned')::integer as assigned_count,
			count(*) filter (where status = 'in_progress')::integer as in_progress_count,
			count(*) filter (where status = 'waiting_on_requester')::integer as waiting_count,
			count(*) filter (where status = 'resolved' and resolved_at >= now() - interval '30 days')::integer as resolved_30d,
			avg(extract(epoch from (resolved_at - created_at))) filter (
				where status = 'resolved' and resolved_at >= now() - interval '30 days'
			) as avg_resolution_seconds
		from visible_tickets
	),
	scoped_handlers as (
		select distinct p.id, p.full_name
		from public.profiles p
		join public.role_permissions rp on rp.role_id = p.role_id and rp.permission = 'tickets.handle'
		left join public.user_departments ud on ud.user_id = p.id
		where p.status = 'active'
			and (
				(p_department_id is not null and ud.department_id = p_department_id)
				or (
					p_department_id is null
					and (
						public.has_permission('tickets.view_all')
						or ud.department_id in (select public.my_department_ids())
					)
				)
			)
	),
	agent_rows as (
		select
			h.id::text as agent_id,
			h.full_name as agent_name,
			count(t.id) filter (where t.status <> 'resolved')::integer as open_count,
			count(t.id) filter (where t.status = 'resolved' and t.resolved_at >= now() - interval '30 days')::integer as resolved_30d_count
		from scoped_handlers h
		left join visible_tickets t on t.assignee_id = h.id
		group by h.id, h.full_name

		union all

		select
			null as agent_id,
			'Unassigned' as agent_name,
			count(*) filter (where status <> 'resolved' and assignee_id is null)::integer as open_count,
			0::integer as resolved_30d_count
		from visible_tickets
	),
	dept_rows as (
		select
			d.id::text as department_id,
			d.name as department_name,
			d.code as department_code,
			count(t.id) filter (where t.status <> 'resolved')::integer as open_count,
			count(t.id) filter (where t.status = 'new')::integer as new_count,
			count(t.id) filter (where t.status = 'resolved' and t.resolved_at >= now() - interval '30 days')::integer as resolved_30d_count
		from public.departments d
		left join visible_tickets t on t.department_id = d.id
		where d.is_active = true
			and (p_department_id is null or d.id = p_department_id)
			and (
				public.has_permission('tickets.view_all')
				or d.id in (select public.my_department_ids())
			)
		group by d.id, d.name, d.code, d.sort_order
	)
	select jsonb_build_object(
		'open_total', coalesce((select open_total from status_counts), 0),
		'by_status', jsonb_build_object(
			'new', coalesce((select new_count from status_counts), 0),
			'assigned', coalesce((select assigned_count from status_counts), 0),
			'in_progress', coalesce((select in_progress_count from status_counts), 0),
			'waiting_on_requester', coalesce((select waiting_count from status_counts), 0)
		),
		'resolved_30d', coalesce((select resolved_30d from status_counts), 0),
		'avg_resolution_seconds', (select round(avg_resolution_seconds)::integer from status_counts),
		'per_agent', coalesce(
			(
				select jsonb_agg(
					jsonb_build_object(
						'agent_id', agent_id,
						'agent_name', agent_name,
						'open_count', open_count,
						'resolved_30d_count', resolved_30d_count
					)
					order by (agent_id is null), open_count desc, agent_name asc
				)
				from agent_rows
			),
			'[]'::jsonb
		),
		'per_department', coalesce(
			(
				select jsonb_agg(
					jsonb_build_object(
						'department_id', department_id,
						'department_name', department_name,
						'department_code', department_code,
						'open_count', open_count,
						'new_count', new_count,
						'resolved_30d_count', resolved_30d_count
					)
					order by open_count desc, department_name asc
				)
				from dept_rows
			),
			'[]'::jsonb
		)
	);
$$;

-- ============================================================================
-- 10. Row-Level Security (RLS ON for every table, default deny)
-- ============================================================================

alter table public.departments enable row level security;
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.user_departments enable row level security;
alter table public.account_directory enable row level security;
alter table public.notifications enable row level security;

-- departments
create policy departments_active_select
	on public.departments for select
	to authenticated
	using (
		(select public.is_active_user())
		and (
			is_active = true
			or (select public.has_permission('admin.departments'))
			or (select public.has_permission('admin.categories'))
			or (select public.has_permission('admin.users'))
			or (select public.has_permission('tickets.view_all'))
			or id in (select public.my_department_ids())
		)
	);

create policy departments_admin_insert
	on public.departments for insert
	to authenticated
	with check ((select public.has_permission('admin.departments')));

create policy departments_admin_update
	on public.departments for update
	to authenticated
	using ((select public.has_permission('admin.departments')))
	with check ((select public.has_permission('admin.departments')));

create policy departments_admin_delete
	on public.departments for delete
	to authenticated
	using ((select public.has_permission('admin.departments')));

-- roles
create policy roles_select
	on public.roles for select
	to authenticated
	using (
		(select public.is_active_user())
		and (
			is_active = true
			or (select public.has_permission('admin.roles'))
			or (select public.has_permission('admin.users'))
			or id = (select role_id from public.profiles where id = (select auth.uid()))
		)
	);

create policy roles_admin_insert
	on public.roles for insert
	to authenticated
	with check ((select public.has_permission('admin.roles')));

create policy roles_admin_update
	on public.roles for update
	to authenticated
	using ((select public.has_permission('admin.roles')))
	with check ((select public.has_permission('admin.roles')));

create policy roles_admin_delete
	on public.roles for delete
	to authenticated
	using ((select public.has_permission('admin.roles')));

-- role_permissions
create policy role_permissions_select
	on public.role_permissions for select
	to authenticated
	using ((select public.is_active_user()));

create policy role_permissions_admin_insert
	on public.role_permissions for insert
	to authenticated
	with check ((select public.has_permission('admin.roles')));

create policy role_permissions_admin_delete
	on public.role_permissions for delete
	to authenticated
	using ((select public.has_permission('admin.roles')));

-- profiles
create policy profiles_select
	on public.profiles for select
	to authenticated
	using (
		id = (select auth.uid())
		or (select public.has_permission('admin.users'))
		or (select public.has_permission('tickets.view_all'))
		or (select public.has_permission('tickets.view_department'))
		or exists (
			select 1
			from public.tickets t
			where t.requester_id = (select auth.uid())
				and (
					t.assignee_id = profiles.id
					or exists (
						select 1
						from public.ticket_messages m
						where m.ticket_id = t.id
							and m.is_internal = false
							and m.author_id = profiles.id
					)
				)
		)
	);

create policy profiles_admin_update
	on public.profiles for update
	to authenticated
	using ((select public.has_permission('admin.users')))
	with check ((select public.has_permission('admin.users')));

-- user_departments
create policy user_departments_select
	on public.user_departments for select
	to authenticated
	using (
		user_id = (select auth.uid())
		or (select public.has_permission('admin.users'))
		or (select public.has_permission('tickets.view_all'))
		or (
			(select public.has_permission('tickets.view_department'))
			and department_id in (select public.my_department_ids())
		)
	);

create policy user_departments_admin_insert
	on public.user_departments for insert
	to authenticated
	with check ((select public.has_permission('admin.users')));

create policy user_departments_admin_delete
	on public.user_departments for delete
	to authenticated
	using ((select public.has_permission('admin.users')));

-- account_directory (admin.users only; activation runs via service_role server action)
create policy account_directory_admin_all
	on public.account_directory for all
	to authenticated
	using ((select public.has_permission('admin.users')))
	with check ((select public.has_permission('admin.users')));

-- categories
create policy categories_select
	on public.categories for select
	to authenticated
	using (
		(select public.is_active_user())
		and (
			is_active = true
			or (select public.has_permission('admin.categories'))
			or (select public.has_permission('tickets.view_all'))
			or (select public.has_permission('tickets.view_department'))
		)
	);

create policy categories_admin_insert
	on public.categories for insert
	to authenticated
	with check ((select public.has_permission('admin.categories')));

create policy categories_admin_update
	on public.categories for update
	to authenticated
	using ((select public.has_permission('admin.categories')))
	with check ((select public.has_permission('admin.categories')));

create policy categories_admin_delete
	on public.categories for delete
	to authenticated
	using ((select public.has_permission('admin.categories')));

-- tickets
create policy tickets_select
	on public.tickets for select
	to authenticated
	using (
		(select public.is_active_user())
		and (
			requester_id = (select auth.uid())
			or (select public.has_permission('tickets.view_all'))
			or (
				(select public.has_permission('tickets.view_department'))
				and department_id in (select public.my_department_ids())
			)
		)
	);

create policy tickets_requester_insert
	on public.tickets for insert
	to authenticated
	with check (
		(select public.has_permission('tickets.create'))
		and requester_id = (select auth.uid())
		and status = 'new'
		and assignee_id is null
	);

create policy tickets_handler_update
	on public.tickets for update
	to authenticated
	using (
		(select public.has_permission('tickets.handle'))
		and (
			(select public.has_permission('tickets.view_all'))
			or department_id in (select public.my_department_ids())
		)
	)
	with check (
		(select public.has_permission('tickets.handle'))
		and (
			(select public.has_permission('tickets.view_all'))
			or department_id in (select public.my_department_ids())
			or (select public.has_permission('tickets.transfer'))
		)
	);

create policy tickets_requester_update
	on public.tickets for update
	to authenticated
	using (
		(select public.is_active_user())
		and requester_id = (select auth.uid())
	)
	with check (
		(select public.is_active_user())
		and requester_id = (select auth.uid())
	);

-- ticket_messages (requesters NEVER see internal notes)
create policy ticket_messages_select
	on public.ticket_messages for select
	to authenticated
	using (
		(select public.is_active_user())
		and (
			public.is_ticket_staff(ticket_id)
			or (
				is_internal = false
				and exists (
					select 1
					from public.tickets t
					where t.id = ticket_messages.ticket_id
						and t.requester_id = (select auth.uid())
				)
			)
		)
	);

create policy ticket_messages_insert
	on public.ticket_messages for insert
	to authenticated
	with check (
		(select public.is_active_user())
		and author_id = (select auth.uid())
		and (
			public.can_handle_ticket(ticket_id)
			or (
				is_internal = false
				and exists (
					select 1
					from public.tickets t
					where t.id = ticket_messages.ticket_id
						and t.requester_id = (select auth.uid())
				)
			)
		)
	);

-- ticket_attachments
create policy ticket_attachments_select
	on public.ticket_attachments for select
	to authenticated
	using (public.can_view_ticket(ticket_id));

-- storage.objects (requester OR authorized department staff can generate signed view URLs)
create policy ticket_attachments_storage_select
	on storage.objects for select
	to authenticated
	using (
		bucket_id = 'ticket-attachments'
		and name ~ '^tickets/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
		and public.can_view_ticket(split_part(name, '/', 2)::uuid)
	);

-- notifications
create policy notifications_own_select
	on public.notifications for select
	to authenticated
	using (
		(select public.is_active_user())
		and user_id = (select auth.uid())
	);

create policy notifications_own_update
	on public.notifications for update
	to authenticated
	using (
		(select public.is_active_user())
		and user_id = (select auth.uid())
	)
	with check (
		(select public.is_active_user())
		and user_id = (select auth.uid())
	);

-- audit_logs
create policy audit_logs_admin_select
	on public.audit_logs for select
	to authenticated
	using ((select public.has_permission('admin.audit')));

create policy audit_logs_ticket_staff_select
	on public.audit_logs for select
	to authenticated
	using (
		entity_type = 'ticket'
		and entity_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
		and public.is_ticket_staff(entity_id::uuid)
	);

create policy audit_logs_user_insert
	on public.audit_logs for insert
	to authenticated
	with check (
		(select public.is_active_user())
		and actor_id = (select auth.uid())
	);

-- ============================================================================
-- 11. Explicit least-privilege SQL grants
-- ============================================================================

grant select, insert, update, delete on table public.departments to authenticated;
grant select, insert, update, delete on table public.roles to authenticated;
grant select, insert, delete on table public.role_permissions to authenticated;
grant select, update on table public.profiles to authenticated;
grant select, insert, delete on table public.user_departments to authenticated;
grant select, insert, update, delete on table public.account_directory to authenticated;
grant select, insert, update, delete on table public.categories to authenticated;
grant select, insert, update on table public.tickets to authenticated;
grant select, insert on table public.ticket_messages to authenticated;
grant select on table public.ticket_attachments to authenticated;
grant select, update on table public.notifications to authenticated;
grant select, insert on table public.audit_logs to authenticated;

grant all on table
	public.departments,
	public.roles,
	public.role_permissions,
	public.profiles,
	public.user_departments,
	public.account_directory,
	public.categories,
	public.tickets,
	public.ticket_messages,
	public.ticket_attachments,
	public.notifications,
	public.audit_logs,
	public.rate_limits
	to service_role;

grant usage, select on all sequences in schema public to authenticated, service_role;

revoke all on function public.health_check() from public;
grant execute on function public.health_check() to anon, authenticated, service_role;

revoke all on function public.is_active_user() from public, anon;
grant execute on function public.is_active_user() to authenticated, service_role;

revoke all on function public.has_permission(text) from public, anon;
grant execute on function public.has_permission(text) to authenticated, service_role;

revoke all on function public.my_department_ids() from public, anon;
grant execute on function public.my_department_ids() to authenticated, service_role;

revoke all on function public.is_ticket_staff(uuid) from public, anon;
grant execute on function public.is_ticket_staff(uuid) to authenticated, service_role;

revoke all on function public.can_view_ticket(uuid) from public, anon;
grant execute on function public.can_view_ticket(uuid) to authenticated, service_role;

revoke all on function public.can_handle_ticket(uuid) from public, anon;
grant execute on function public.can_handle_ticket(uuid) to authenticated, service_role;

revoke all on function public.user_has_permission(uuid, text) from public, anon;
grant execute on function public.user_has_permission(uuid, text) to authenticated, service_role;

revoke all on function public.dashboard_stats(uuid) from public, anon;
grant execute on function public.dashboard_stats(uuid) to authenticated, service_role;
