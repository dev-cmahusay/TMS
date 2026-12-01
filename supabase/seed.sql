-- Comprehensive, idempotent demo/starter seed for the General Multi-Department TMS.
-- Safe to run in Supabase SQL Editor or via `supabase db reset`.
--
-- Demo Accounts (password for all demo accounts: DemoPassword123!):
--   1. System Admin      | email: admin@tms.demo     | ID: ADM-001
--   2. IT Dept Head      | email: it.lead@tms.demo   | ID: IT-001
--   3. Facilities Staff  | email: fac.staff@tms.demo | ID: FAC-001
--   4. Registrar Staff   | email: reg.staff@tms.demo | ID: REG-001
--   5. Requester         | email: requester@tms.demo | ID: 2026-0001
--
-- Unclaimed Activation Directory Entries (test at /activate):
--   - ID: 2026-0002 (Maria Clara)   | Activation Code: DEMO-2026
--   - ID: 2026-0003 (Jose Rizal)    | Activation Code: DEMO-2027
--   - ID: EMP-005   (Pedro Penduko) | Activation Code: DEMO-2028 (Finance Staff)

do $$
declare
	-- Roles
	v_role_requester uuid;
	v_role_staff uuid;
	v_role_head uuid;
	v_role_admin uuid;
	v_role_auditor uuid;

	-- Departments
	v_dept_it uuid;
	v_dept_fac uuid;
	v_dept_reg uuid;
	v_dept_fin uuid;

	-- Sample categories
	v_cat_it_wifi smallint;
	v_cat_it_pc smallint;
	v_cat_fac_elec smallint;
	v_cat_fac_ac smallint;
	v_cat_reg_doc smallint;
	v_cat_reg_id smallint;
	v_cat_fin_sup smallint;

	-- Sample users (deterministic UUIDs so script is idempotent)
	v_user_admin uuid := '10000000-0000-4000-8000-000000000001';
	v_user_it uuid := '10000000-0000-4000-8000-000000000002';
	v_user_fac uuid := '10000000-0000-4000-8000-000000000003';
	v_user_reg uuid := '10000000-0000-4000-8000-000000000004';
	v_user_req uuid := '10000000-0000-4000-8000-000000000005';
	v_pw_hash text := extensions.crypt('DemoPassword123!', extensions.gen_salt('bf'));

	-- Sample tickets
	v_t1 uuid := '20000000-0000-4000-8000-000000000001';
	v_t2 uuid := '20000000-0000-4000-8000-000000000002';
	v_t3 uuid := '20000000-0000-4000-8000-000000000003';
	v_t4 uuid := '20000000-0000-4000-8000-000000000004';
	v_t5 uuid := '20000000-0000-4000-8000-000000000005';
	v_t6 uuid := '20000000-0000-4000-8000-000000000006';
	v_t7 uuid := '20000000-0000-4000-8000-000000000007';
begin
	-- =========================================================================
	-- 1. Roles (4 baseline + 1 custom example role)
	-- =========================================================================
	select id into v_role_requester from public.roles where lower(name) = 'requester' limit 1;
	select id into v_role_staff from public.roles where lower(name) = 'department staff' limit 1;
	select id into v_role_head from public.roles where lower(name) = 'department head' limit 1;
	select id into v_role_admin from public.roles where lower(name) = 'system admin' limit 1;

	insert into public.roles (name, description, is_default, is_active, sort_order)
	values ('Operations Auditor', 'Read-only cross-department visibility for metrics and audit logs.', false, true, 50)
	on conflict do nothing;
	select id into v_role_auditor from public.roles where lower(name) = 'operations auditor' limit 1;

	if v_role_auditor is not null then
		insert into public.role_permissions (role_id, permission) values
			(v_role_auditor, 'tickets.create'),
			(v_role_auditor, 'tickets.view_all'),
			(v_role_auditor, 'dashboard.view'),
			(v_role_auditor, 'admin.audit')
		on conflict do nothing;
	end if;

	-- =========================================================================
	-- 2. Departments
	-- =========================================================================
	insert into public.departments (name, code, description, is_active, sort_order)
	values ('IT Support', 'IT', 'Computers, network, accounts, and software requests.', true, 10)
	on conflict do nothing;
	select id into v_dept_it from public.departments where lower(trim(name)) = 'it support' limit 1;

	insert into public.departments (name, code, description, is_active, sort_order)
	values ('Facilities & Maintenance', 'FAC', 'Repairs, electrical, plumbing, and room setup.', true, 20)
	on conflict do nothing;
	select id into v_dept_fac from public.departments where lower(trim(name)) = 'facilities & maintenance' limit 1;

	insert into public.departments (name, code, description, is_active, sort_order)
	values ('Registrar & Records', 'REG', 'Records, certificates, enrollment, and ID requests.', true, 30)
	on conflict do nothing;
	select id into v_dept_reg from public.departments where lower(trim(name)) = 'registrar & records' limit 1;

	insert into public.departments (name, code, description, is_active, sort_order)
	values ('Finance & Admin', 'FIN', 'Billing, reimbursements, supplies, and HR inquiries.', true, 40)
	on conflict do nothing;
	select id into v_dept_fin from public.departments where lower(trim(name)) = 'finance & admin' limit 1;

	-- =========================================================================
	-- 3. Department-scoped Categories
	-- =========================================================================
	if v_dept_it is not null then
		insert into public.categories (department_id, name, sort_order, is_active) values
			(v_dept_it, 'Computer / Laptop', 10, true),
			(v_dept_it, 'Internet / Wi-Fi', 20, true),
			(v_dept_it, 'Printer / Scanner', 30, true),
			(v_dept_it, 'Account / Password', 40, true),
			(v_dept_it, 'Software / Installation', 50, true),
			(v_dept_it, 'Other IT Issue', 60, true)
		on conflict do nothing;
		select id into v_cat_it_wifi from public.categories where department_id = v_dept_it and lower(trim(name)) = 'internet / wi-fi' limit 1;
		select id into v_cat_it_pc from public.categories where department_id = v_dept_it and lower(trim(name)) = 'computer / laptop' limit 1;
	end if;

	if v_dept_fac is not null then
		insert into public.categories (department_id, name, sort_order, is_active) values
			(v_dept_fac, 'Electrical / Lighting', 10, true),
			(v_dept_fac, 'Plumbing / Water', 20, true),
			(v_dept_fac, 'Aircon / Ventilation', 30, true),
			(v_dept_fac, 'Furniture / Room Repair', 40, true),
			(v_dept_fac, 'Other Facilities Request', 50, true)
		on conflict do nothing;
		select id into v_cat_fac_elec from public.categories where department_id = v_dept_fac and lower(trim(name)) = 'electrical / lighting' limit 1;
		select id into v_cat_fac_ac from public.categories where department_id = v_dept_fac and lower(trim(name)) = 'aircon / ventilation' limit 1;
	end if;

	if v_dept_reg is not null then
		insert into public.categories (department_id, name, sort_order, is_active) values
			(v_dept_reg, 'Document / Certificate Request', 10, true),
			(v_dept_reg, 'Enrollment / Transfer', 20, true),
			(v_dept_reg, 'ID Replacement', 30, true),
			(v_dept_reg, 'Record Correction', 40, true),
			(v_dept_reg, 'Other Registrar Inquiry', 50, true)
		on conflict do nothing;
		select id into v_cat_reg_doc from public.categories where department_id = v_dept_reg and lower(trim(name)) = 'document / certificate request' limit 1;
		select id into v_cat_reg_id from public.categories where department_id = v_dept_reg and lower(trim(name)) = 'id replacement' limit 1;
	end if;

	if v_dept_fin is not null then
		insert into public.categories (department_id, name, sort_order, is_active) values
			(v_dept_fin, 'Billing / Payment Inquiry', 10, true),
			(v_dept_fin, 'Supplies / Procurement', 20, true),
			(v_dept_fin, 'Reimbursement', 30, true),
			(v_dept_fin, 'Other Finance / Admin', 40, true)
		on conflict do nothing;
		select id into v_cat_fin_sup from public.categories where department_id = v_dept_fin and lower(trim(name)) = 'supplies / procurement' limit 1;
	end if;

	-- =========================================================================
	-- 4. Sample Auth Users + Profiles + Department Memberships
	-- =========================================================================
	-- Helper pattern: insert into auth.users + auth.identities if email doesn't exist yet
	if not exists (select 1 from auth.users where email = 'admin@tms.demo') then
		insert into auth.users (
			id, instance_id, aud, role, email, encrypted_password,
			email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
			created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change
		) values (
			v_user_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
			'admin@tms.demo', v_pw_hash, now(),
			'{"provider":"email","providers":["email"]}'::jsonb,
			jsonb_build_object('full_name', 'Alex Reyes (Demo Admin)', 'external_id', 'ADM-001'),
			now(), now(), '', '', '', ''
		);
		insert into auth.identities (id, user_id, identity_data, provider, provider_id, created_at, updated_at)
		values (gen_random_uuid(), v_user_admin, jsonb_build_object('sub', v_user_admin::text, 'email', 'admin@tms.demo'), 'email', v_user_admin::text, now(), now());
	else
		select id into v_user_admin from auth.users where email = 'admin@tms.demo' limit 1;
	end if;

	if not exists (select 1 from auth.users where email = 'it.lead@tms.demo') then
		insert into auth.users (
			id, instance_id, aud, role, email, encrypted_password,
			email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
			created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change
		) values (
			v_user_it, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
			'it.lead@tms.demo', v_pw_hash, now(),
			'{"provider":"email","providers":["email"]}'::jsonb,
			jsonb_build_object('full_name', 'Carlo Mendoza (IT Head)', 'external_id', 'IT-001'),
			now(), now(), '', '', '', ''
		);
		insert into auth.identities (id, user_id, identity_data, provider, provider_id, created_at, updated_at)
		values (gen_random_uuid(), v_user_it, jsonb_build_object('sub', v_user_it::text, 'email', 'it.lead@tms.demo'), 'email', v_user_it::text, now(), now());
	else
		select id into v_user_it from auth.users where email = 'it.lead@tms.demo' limit 1;
	end if;

	if not exists (select 1 from auth.users where email = 'fac.staff@tms.demo') then
		insert into auth.users (
			id, instance_id, aud, role, email, encrypted_password,
			email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
			created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change
		) values (
			v_user_fac, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
			'fac.staff@tms.demo', v_pw_hash, now(),
			'{"provider":"email","providers":["email"]}'::jsonb,
			jsonb_build_object('full_name', 'Ramon Villanueva (Facilities)', 'external_id', 'FAC-001'),
			now(), now(), '', '', '', ''
		);
		insert into auth.identities (id, user_id, identity_data, provider, provider_id, created_at, updated_at)
		values (gen_random_uuid(), v_user_fac, jsonb_build_object('sub', v_user_fac::text, 'email', 'fac.staff@tms.demo'), 'email', v_user_fac::text, now(), now());
	else
		select id into v_user_fac from auth.users where email = 'fac.staff@tms.demo' limit 1;
	end if;

	if not exists (select 1 from auth.users where email = 'reg.staff@tms.demo') then
		insert into auth.users (
			id, instance_id, aud, role, email, encrypted_password,
			email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
			created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change
		) values (
			v_user_reg, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
			'reg.staff@tms.demo', v_pw_hash, now(),
			'{"provider":"email","providers":["email"]}'::jsonb,
			jsonb_build_object('full_name', 'Elena Bautista (Registrar)', 'external_id', 'REG-001'),
			now(), now(), '', '', '', ''
		);
		insert into auth.identities (id, user_id, identity_data, provider, provider_id, created_at, updated_at)
		values (gen_random_uuid(), v_user_reg, jsonb_build_object('sub', v_user_reg::text, 'email', 'reg.staff@tms.demo'), 'email', v_user_reg::text, now(), now());
	else
		select id into v_user_reg from auth.users where email = 'reg.staff@tms.demo' limit 1;
	end if;

	if not exists (select 1 from auth.users where email = 'requester@tms.demo') then
		insert into auth.users (
			id, instance_id, aud, role, email, encrypted_password,
			email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
			created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change
		) values (
			v_user_req, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
			'requester@tms.demo', v_pw_hash, now(),
			'{"provider":"email","providers":["email"]}'::jsonb,
			jsonb_build_object('full_name', 'Juan Dela Cruz', 'external_id', '2026-0001'),
			now(), now(), '', '', '', ''
		);
		insert into auth.identities (id, user_id, identity_data, provider, provider_id, created_at, updated_at)
		values (gen_random_uuid(), v_user_req, jsonb_build_object('sub', v_user_req::text, 'email', 'requester@tms.demo'), 'email', v_user_req::text, now(), now());
	else
		select id into v_user_req from auth.users where email = 'requester@tms.demo' limit 1;
	end if;

	-- Ensure profiles have exact roles, IDs, and active status
	update public.profiles set full_name = 'Alex Reyes (Demo Admin)', external_id = 'ADM-001', role_id = v_role_admin, status = 'active' where id = v_user_admin;
	update public.profiles set full_name = 'Carlo Mendoza (IT Head)', external_id = 'IT-001', role_id = v_role_head, status = 'active' where id = v_user_it;
	update public.profiles set full_name = 'Ramon Villanueva (Facilities)', external_id = 'FAC-001', role_id = v_role_staff, status = 'active' where id = v_user_fac;
	update public.profiles set full_name = 'Elena Bautista (Registrar)', external_id = 'REG-001', role_id = v_role_staff, status = 'active' where id = v_user_reg;
	update public.profiles set full_name = 'Juan Dela Cruz', external_id = '2026-0001', role_id = v_role_requester, status = 'active', contact_number = '0917-555-0101' where id = v_user_req;

	-- Assign staff to their departments
	insert into public.user_departments (user_id, department_id) values
		(v_user_it, v_dept_it),
		(v_user_fac, v_dept_fac),
		(v_user_reg, v_dept_reg)
	on conflict do nothing;

	-- =========================================================================
	-- 5. Unclaimed Activation Directory Entries (test /activate)
	-- =========================================================================
	insert into public.account_directory (external_id, full_name, claim_code_hash, default_role_id, default_department_id)
	values
		('2026-0002', 'Maria Clara', encode(extensions.digest('claim:DEMO2026', 'sha256'), 'hex'), v_role_requester, null),
		('2026-0003', 'Jose Rizal', encode(extensions.digest('claim:DEMO2027', 'sha256'), 'hex'), v_role_requester, null),
		('EMP-005', 'Pedro Penduko', encode(extensions.digest('claim:DEMO2028', 'sha256'), 'hex'), v_role_staff, v_dept_fin)
	on conflict do nothing;

	-- =========================================================================
	-- 6. Sample Multi-Department Tickets, Messages, Notes & Notifications
	-- =========================================================================
	if not exists (select 1 from public.tickets where id = v_t1) then
		-- Ticket 1: IT Support — New (Unassigned)
		insert into public.tickets (id, requester_id, department_id, category_id, subject, description, status, priority, assignee_id, created_at, updated_at)
		values (
			v_t1, v_user_req, v_dept_it, v_cat_it_wifi,
			'Wi-Fi disconnects every 10 minutes in Room 302',
			'Both teacher laptop and tablets lose Wi-Fi connection in Room 302 (3rd floor east wing) around 9 AM daily.',
			'new', 'high', null, now() - interval '2 hours', now() - interval '2 hours'
		);
		insert into public.ticket_messages (ticket_id, author_id, body, is_internal, created_at) values
			(v_t1, null, 'Ticket created and routed to IT Support.', false, now() - interval '2 hours');

		-- Ticket 2: IT Support — In Progress (with internal note + public reply)
		insert into public.tickets (id, requester_id, department_id, category_id, subject, description, status, priority, assignee_id, created_at, updated_at)
		values (
			v_t2, v_user_fac, v_dept_it, v_cat_it_pc,
			'Maintenance office desktop will not boot past BIOS',
			'The desktop PC at the Facilities counter shows a disk read error after yesterday''s power outage.',
			'in_progress', 'urgent', v_user_it, now() - interval '1 day', now() - interval '3 hours'
		);
		insert into public.ticket_messages (ticket_id, author_id, body, is_internal, created_at) values
			(v_t2, null, 'Ticket created and routed to IT Support.', false, now() - interval '1 day'),
			(v_t2, v_user_it, 'Internal check: SATA cable looks loose; bringing spare SSD in case drive failed.', true, now() - interval '6 hours'),
			(v_t2, v_user_it, 'Hi Ramon, I checked the unit and am testing a replacement drive now. Will update you by 3 PM.', false, now() - interval '3 hours');

		-- Ticket 3: Facilities — Waiting on Requester (tests auto-resume when Juan replies!)
		insert into public.tickets (id, requester_id, department_id, category_id, subject, description, status, priority, assignee_id, created_at, updated_at)
		values (
			v_t3, v_user_req, v_dept_fac, v_cat_fac_ac,
			'Aircon unit dripping water in Lab B',
			'The wall-mounted split AC near the whiteboard in Lab B is leaking water onto the desk below.',
			'waiting_on_requester', 'high', v_user_fac, now() - interval '18 hours', now() - interval '4 hours'
		);
		insert into public.ticket_messages (ticket_id, author_id, body, is_internal, created_at) values
			(v_t3, null, 'Ticket created and routed to Facilities & Maintenance.', false, now() - interval '18 hours'),
			(v_t3, v_user_fac, 'Internal note: likely clogged drain line, bring wet vacuum.', true, now() - interval '5 hours'),
			(v_t3, v_user_fac, 'Hi Juan, what time is Lab B vacant tomorrow so our technician can clean the drain line?', false, now() - interval '4 hours');

		-- Ticket 4: Facilities — Resolved (tests Reopen + 30-day avg resolution metric!)
		insert into public.tickets (id, requester_id, department_id, category_id, subject, description, status, priority, assignee_id, created_at, updated_at, resolved_at)
		values (
			v_t4, v_user_req, v_dept_fac, v_cat_fac_elec,
			'Flickering fluorescent lights in Hallway 2B',
			'Two overhead LED tubes outside Room 205 have been flickering since Monday morning.',
			'resolved', 'normal', v_user_fac, now() - interval '3 days', now() - interval '2 days 20 hours', now() - interval '2 days 20 hours'
		);
		insert into public.ticket_messages (ticket_id, author_id, body, is_internal, created_at) values
			(v_t4, null, 'Ticket created and routed to Facilities & Maintenance.', false, now() - interval '3 days'),
			(v_t4, v_user_fac, 'Replaced both LED tubes and starters in Hallway 2B. Please reopen if flickering returns.', false, now() - interval '2 days 20 hours');

		-- Ticket 5: Registrar — Assigned
		insert into public.tickets (id, requester_id, department_id, category_id, subject, description, status, priority, assignee_id, created_at, updated_at)
		values (
			v_t5, v_user_req, v_dept_reg, v_cat_reg_doc,
			'Request for Certified True Copy of Enrollment Certificate',
			'Need 2 certified copies of my enrollment certificate for scholarship renewal before Friday.',
			'assigned', 'normal', v_user_reg, now() - interval '8 hours', now() - interval '6 hours'
		);
		insert into public.ticket_messages (ticket_id, author_id, body, is_internal, created_at) values
			(v_t5, null, 'Ticket created and routed to Registrar & Records.', false, now() - interval '8 hours');

		-- Ticket 6: Registrar — Resolved
		insert into public.tickets (id, requester_id, department_id, category_id, subject, description, status, priority, assignee_id, created_at, updated_at, resolved_at)
		values (
			v_t6, v_user_it, v_dept_reg, v_cat_reg_id,
			'Replacement staff ID lanyard and badge reprint',
			'My ID badge cracked and the barcode no longer scans at the gate.',
			'resolved', 'low', v_user_reg, now() - interval '5 days', now() - interval '4 days 18 hours', now() - interval '4 days 18 hours'
		);
		insert into public.ticket_messages (ticket_id, author_id, body, is_internal, created_at) values
			(v_t6, null, 'Ticket created and routed to Registrar & Records.', false, now() - interval '5 days'),
			(v_t6, v_user_reg, 'Your new ID badge is printed and ready for pickup at Window 2.', false, now() - interval '4 days 18 hours');

		-- Ticket 7: Finance & Admin — New (Unassigned)
		insert into public.tickets (id, requester_id, department_id, category_id, subject, description, status, priority, assignee_id, created_at, updated_at)
		values (
			v_t7, v_user_reg, v_dept_fin, v_cat_fin_sup,
			'Restock bond paper (A4 & Legal) for Registrar office',
			'Requesting 5 reams of A4 and 3 reams of Legal bond paper for end-of-term certificate printing.',
			'new', 'normal', null, now() - interval '1 hour', now() - interval '1 hour'
		);
		insert into public.ticket_messages (ticket_id, author_id, body, is_internal, created_at) values
			(v_t7, null, 'Ticket created and routed to Finance & Admin.', false, now() - interval '1 hour');

		-- Sample in-app notifications
		insert into public.notifications (user_id, ticket_id, type, title, body, is_read, created_at) values
			(v_user_req, v_t3, 'ticket.replied', 'Action needed on your Lab B aircon ticket', 'Ramon Villanueva (Facilities): What time is Lab B vacant tomorrow so our technician can clean the drain line?', false, now() - interval '4 hours'),
			(v_user_it, v_t1, 'ticket.created', 'New ticket in IT Support', 'Juan Dela Cruz: Wi-Fi disconnects every 10 minutes in Room 302', false, now() - interval '2 hours'),
			(v_user_fac, v_t2, 'ticket.replied', 'New reply from IT Support', 'Carlo Mendoza (IT Head): Testing a replacement drive now. Will update you by 3 PM.', false, now() - interval '3 hours');
	end if;
end $$;
