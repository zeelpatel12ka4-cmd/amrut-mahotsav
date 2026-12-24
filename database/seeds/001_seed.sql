-- =============================================================================
-- Amrut Mahotsav 2026 — Seed Data
-- Verified against Jotana Alumni Data Collection (2).xlsx (8 distinct raw schools)
-- =============================================================================

INSERT INTO public.schools (code, name_gu, name_en, aliases, is_active, sort_order) VALUES
  (
    'SRSV',
    'શ્રી રામ સર્વ વિદ્યાલય',
    'Shree Ram Sarva Vidyalaya',
    ARRAY['શ્રી રામ સર્વ વિદ્યાલય', 'Shree Ram Sarva Vidyalaya', 'SRSV', 'Ram Sarva Vidyalaya'],
    true, 1
  ),
  (
    'SJKV',
    'શ્રી જાનકી કન્યા વિદ્યાલય',
    'Shree Janki Kanya Vidyalaya',
    ARRAY['શ્રી જાનકી કન્યા વિદ્યાલય', 'Janki kanya vidyalay', 'Shree Janki Kanya Vidyalaya', 'SJKV'],
    true, 2
  ),
  (
    'DNPP_POLY',
    'ડૉ. નટુભાઈ પી. પટેલ પોલિટેકનિક',
    'Dr. Natubhai P. Patel Polytechnic',
    ARRAY['ડૉ. નટુભાઈ પી. પટેલ પોલિટેકનિક', 'Dr. N. P. Patel Polytechnic'],
    true, 3
  ),
  (
    'DNPP_ITI',
    'ડૉ. એન. પી. પટેલ ITI',
    'Dr. N. P. Patel ITI',
    ARRAY['ડૉ. એન. પી. પટેલ ITI', 'Dr. N. P. Patel ITI'],
    true, 4
  ),
  (
    'EXT_SARV_JAK',
    'સાર્વજનિક વિદ્યાલય જાકાસણા',
    'Sarvajanik Vidyalaya Jakasana',
    ARRAY['સાર્વજનિક વિધાલય  જાકાસણા', 'સાર્વજનિક વિદ્યાલય જાકાસણા'],
    false, 10
  ),
  (
    'EXT_SID_JAK_PRATH',
    'સિદોસણા / જાકાસણા પ્રાથમિક શાળા',
    'Sidosana / Jakasana Primary School',
    ARRAY['Sidosana Prathmik Sala, Jakasana Prathmik Sala'],
    false, 11
  ),
  (
    'EXT_MANGAL_MUD',
    'મંગલ સાધન હાઈસ્કૂલ મુદરડા',
    'Mangal Sadhan High School Mudarda',
    ARRAY['મંગલ સાધન હાઈસ્કૂલ મુદરડા'],
    false, 12
  )
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.counters (code, name, location, status) VALUES
  ('C1', 'Counter 1 — Main Gate A', 'Main Entrance Left', 'active'),
  ('C2', 'Counter 2 — Main Gate B', 'Main Entrance Right', 'active'),
  ('C3', 'Counter 3 — Help Desk',   'Registration Hall', 'active'),
  ('C4', 'Counter 4 — Senior Alumni', 'Welcome Lounge', 'active')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.system_settings (key, value) VALUES
  ('event_config', jsonb_build_object(
    'eventNameEn', 'Amrut Mahotsav 2026',
    'eventNameGu', 'અમૃત મહોત્સવ ૨૦૨૬',
    'legacyPeriod', '1952–2026',
    'day1Date', '2026-12-26',
    'day2Date', '2026-12-27',
    'timezone', 'Asia/Kolkata',
    'registrationPrefix', 'AM26',
    'selfRegistrationOpen', true,
    'otpEnabled', false,
    'volunteerEditEnabled', false
  )),
  ('id_card_layout', jsonb_build_object(
    'preset', 'A6_4UP_A4',
    'widthMm', 105,
    'heightMm', 148,
    'orientation', 'portrait',
    'marginMm', 0,
    'showPhoto', false
  )),
  ('master_excel_latest', 'null'::jsonb)
ON CONFLICT (key) DO NOTHING;
