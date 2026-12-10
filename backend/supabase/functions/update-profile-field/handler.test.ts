import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createClient } from "@supabase/supabase-js";
import { updateProfileField } from "./handler.ts";

function testClient() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
}

async function makeVolunteer(supabase: ReturnType<typeof testClient>) {
  const { data: authUser } = await supabase.auth.admin.createUser({
    email: `profile-field-${crypto.randomUUID()}@example.com`, email_confirm: true,
  });
  const { data } = await supabase.from("volunteers").insert({
    auth_user_id: authUser!.user!.id, full_name: "Profile Field Test",
    email: `profile-field-${crypto.randomUUID()}@example.com`, phone: `0300-${Math.floor(Math.random() * 10000000)}`,
    dob: "1999-01-01", gender: "female", city: "Lahore", province: "Punjab", country: "Pakistan",
    institution: "LUMS", degree_program: "BSCS",
  }).select("id").single();
  return data!.id as string;
}

Deno.test("updateProfileField updates a plain string field (institution)", async () => {
  const supabase = testClient();
  const volunteerId = await makeVolunteer(supabase);

  const result = await updateProfileField(supabase, volunteerId, { fieldName: "institution", newValue: "IBA" });

  assertEquals(result.volunteerId, volunteerId);
  const { data } = await supabase.from("volunteers").select("institution").eq("id", volunteerId).single();
  assertEquals(data!.institution, "IBA");
});

Deno.test("updateProfileField updates degree_program without writing an audit row", async () => {
  const supabase = testClient();
  const volunteerId = await makeVolunteer(supabase);

  await updateProfileField(supabase, volunteerId, { fieldName: "degree_program", newValue: "BS Economics" });

  const { data } = await supabase.from("volunteers").select("degree_program").eq("id", volunteerId).single();
  assertEquals(data!.degree_program, "BS Economics");
  const { data: changes } = await supabase.from("profile_field_changes").select("id").eq("volunteer_id", volunteerId);
  assertEquals(changes ?? [], []);
});

Deno.test("updateProfileField updates gender without writing an audit row and rejects direct province/country edits", async () => {
  const supabase = testClient();
  const volunteerId = await makeVolunteer(supabase);

  await updateProfileField(supabase, volunteerId, { fieldName: "gender", newValue: "male" });

  const { data } = await supabase.from("volunteers").select("gender").eq("id", volunteerId).single();
  assertEquals(data!.gender, "male");
  const { data: changes } = await supabase.from("profile_field_changes").select("id").eq("volunteer_id", volunteerId);
  assertEquals(changes ?? [], []);

  await assertRejects(
    // deno-lint-ignore no-explicit-any
    () => updateProfileField(supabase, volunteerId, { fieldName: "country" as any, newValue: "United Kingdom" }),
    Error,
    "invalid_field",
  );
});

Deno.test("updateProfileField updates a numeric field (graduation_year)", async () => {
  const supabase = testClient();
  const volunteerId = await makeVolunteer(supabase);

  await updateProfileField(supabase, volunteerId, { fieldName: "graduation_year", newValue: 2027 });

  const { data } = await supabase.from("volunteers").select("graduation_year").eq("id", volunteerId).single();
  assertEquals(data!.graduation_year, 2027);
});

Deno.test("updateProfileField updates an array field (skills)", async () => {
  const supabase = testClient();
  const volunteerId = await makeVolunteer(supabase);

  await updateProfileField(supabase, volunteerId, { fieldName: "skills", newValue: ["First Aid", "Public Speaking"] });

  const { data } = await supabase.from("volunteers").select("skills").eq("id", volunteerId).single();
  assertEquals(data!.skills, ["First Aid", "Public Speaking"]);
});

Deno.test("updateProfileField updates profile_picture_url", async () => {
  const supabase = testClient();
  const volunteerId = await makeVolunteer(supabase);
  const testUrl = "https://assets.youthrepublic.org/avatars/test-volunteer/avatar.png";

  const result = await updateProfileField(supabase, volunteerId, { fieldName: "profile_picture_url", newValue: testUrl });

  assertEquals(result.volunteerId, volunteerId);
  const { data } = await supabase.from("volunteers").select("profile_picture_url").eq("id", volunteerId).single();
  assertEquals(data!.profile_picture_url, testUrl);
});

Deno.test("updateProfileField never writes profile_field_changes — this endpoint is deliberately unaudited", async () => {
  const supabase = testClient();
  const volunteerId = await makeVolunteer(supabase);

  await updateProfileField(supabase, volunteerId, { fieldName: "city", newValue: "Karachi" });

  const { data } = await supabase.from("profile_field_changes").select("id").eq("volunteer_id", volunteerId);
  assertEquals(data ?? [], []);
});

Deno.test("updateProfileField rejects a field name outside its allowlist rather than trusting client input", async () => {
  const supabase = testClient();
  const volunteerId = await makeVolunteer(supabase);

  await assertRejects(
    // deno-lint-ignore no-explicit-any
    () => updateProfileField(supabase, volunteerId, { fieldName: "status" as any, newValue: "active" }),
    Error,
    "invalid_field",
  );
});

Deno.test("updateProfileField updates physical_verification_requested boolean and rejects non-booleans", async () => {
  const supabase = testClient();
  const volunteerId = await makeVolunteer(supabase);

  await updateProfileField(supabase, volunteerId, { fieldName: "physical_verification_requested", newValue: true });
  const { data } = await supabase
    .from("volunteers")
    .select("physical_verification_requested")
    .eq("id", volunteerId)
    .single();
  assertEquals(data!.physical_verification_requested, true);

  await assertRejects(
    () =>
      updateProfileField(supabase, volunteerId, {
        fieldName: "physical_verification_requested",
        newValue: "yes",
      }),
    Error,
    "invalid_value",
  );
});

Deno.test("updateProfileField syncs province and country=Pakistan when updating city, and rejects non-list cities", async () => {
  const supabase = testClient();
  const volunteerId = await makeVolunteer(supabase);

  const res = await updateProfileField(supabase, volunteerId, { fieldName: "city", newValue: "Karachi" });
  assertEquals(res.city, "Karachi");
  assertEquals(res.province, "Sindh");
  assertEquals(res.country, "Pakistan");

  const { data } = await supabase.from("volunteers").select("city, province, country").eq("id", volunteerId).single();
  assertEquals(data!.city, "Karachi");
  assertEquals(data!.province, "Sindh");
  assertEquals(data!.country, "Pakistan");

  await assertRejects(
    () => updateProfileField(supabase, volunteerId, { fieldName: "city", newValue: "Unknown City" }),
    Error,
    "invalid_city",
  );
});

Deno.test("updateProfileField updates institution and institution_branch atomically", async () => {
  const supabase = testClient();
  const volunteerId = await makeVolunteer(supabase);

  await updateProfileField(supabase, volunteerId, {
    fieldName: "institution",
    newValue: "Lahore Grammar School",
    institutionBranch: "Johar Town Campus",
  });

  const { data } = await supabase.from("volunteers").select("institution, institution_branch").eq("id", volunteerId).single();
  assertEquals(data!.institution, "Lahore Grammar School");
  assertEquals(data!.institution_branch, "Johar Town Campus");

  await updateProfileField(supabase, volunteerId, {
    fieldName: "institution",
    newValue: "Lahore University of Management Sciences (LUMS)",
    institutionBranch: null,
  });

  const { data: cleared } = await supabase.from("volunteers").select("institution, institution_branch").eq("id", volunteerId).single();
  assertEquals(cleared!.institution, "Lahore University of Management Sciences (LUMS)");
  assertEquals(cleared!.institution_branch, null);
});
