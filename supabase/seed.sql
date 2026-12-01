-- Optional starter seed data for a multi-department Ticket Management System
-- Idempotent: admins can edit, rename, archive, or remove any of these in the UI.

do $$
declare
	v_it_id uuid;
	v_fac_id uuid;
	v_reg_id uuid;
	v_fin_id uuid;
begin
	insert into public.departments (name, code, description, is_active, sort_order)
	values ('IT Support', 'IT', 'Computers, network, accounts, and software requests.', true, 10)
	on conflict do nothing;
	select id into v_it_id from public.departments where lower(trim(name)) = 'it support' limit 1;

	insert into public.departments (name, code, description, is_active, sort_order)
	values ('Facilities & Maintenance', 'FAC', 'Repairs, electrical, plumbing, and room setup.', true, 20)
	on conflict do nothing;
	select id into v_fac_id from public.departments where lower(trim(name)) = 'facilities & maintenance' limit 1;

	insert into public.departments (name, code, description, is_active, sort_order)
	values ('Registrar & Records', 'REG', 'Records, certificates, enrollment, and ID requests.', true, 30)
	on conflict do nothing;
	select id into v_reg_id from public.departments where lower(trim(name)) = 'registrar & records' limit 1;

	insert into public.departments (name, code, description, is_active, sort_order)
	values ('Finance & Admin', 'FIN', 'Billing, reimbursements, supplies, and HR inquiries.', true, 40)
	on conflict do nothing;
	select id into v_fin_id from public.departments where lower(trim(name)) = 'finance & admin' limit 1;

	if v_it_id is not null then
		insert into public.categories (department_id, name, sort_order, is_active) values
			(v_it_id, 'Computer / Laptop', 10, true),
			(v_it_id, 'Internet / Wi-Fi', 20, true),
			(v_it_id, 'Printer / Scanner', 30, true),
			(v_it_id, 'Account / Password', 40, true),
			(v_it_id, 'Software / Installation', 50, true),
			(v_it_id, 'Other IT Issue', 60, true)
		on conflict do nothing;
	end if;

	if v_fac_id is not null then
		insert into public.categories (department_id, name, sort_order, is_active) values
			(v_fac_id, 'Electrical / Lighting', 10, true),
			(v_fac_id, 'Plumbing / Water', 20, true),
			(v_fac_id, 'Aircon / Ventilation', 30, true),
			(v_fac_id, 'Furniture / Room Repair', 40, true),
			(v_fac_id, 'Other Facilities Request', 50, true)
		on conflict do nothing;
	end if;

	if v_reg_id is not null then
		insert into public.categories (department_id, name, sort_order, is_active) values
			(v_reg_id, 'Document / Certificate Request', 10, true),
			(v_reg_id, 'Enrollment / Transfer', 20, true),
			(v_reg_id, 'ID Replacement', 30, true),
			(v_reg_id, 'Record Correction', 40, true),
			(v_reg_id, 'Other Registrar Inquiry', 50, true)
		on conflict do nothing;
	end if;

	if v_fin_id is not null then
		insert into public.categories (department_id, name, sort_order, is_active) values
			(v_fin_id, 'Billing / Payment Inquiry', 10, true),
			(v_fin_id, 'Supplies / Procurement', 20, true),
			(v_fin_id, 'Reimbursement', 30, true),
			(v_fin_id, 'Other Finance / Admin', 40, true)
		on conflict do nothing;
	end if;
end $$;
