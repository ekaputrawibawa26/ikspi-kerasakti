
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const respond = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
      },
    });

  if (req.method !== "POST") {
    return respond({ error: "Method tidak diizinkan" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authorization = req.headers.get("Authorization");

    if (!authorization) {
      return respond({ error: "Token login tidak ditemukan" }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: {
        headers: { Authorization: authorization },
      },
    });

    const token = authorization.replace(/^Bearer\s+/i, "");
    const { data: authData, error: authError } =
      await userClient.auth.getUser(token);

    if (authError || !authData.user) {
      return respond({ error: "Login tidak valid" }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceKey);

    const { data: requester, error: requesterError } =
      await adminClient
        .from("profiles")
        .select("role, is_active")
        .eq("id", authData.user.id)
        .single();

    if (
      requesterError ||
      !requester ||
      requester.is_active !== true ||
      !["ketua_ranting", "ketua_pusat", "admin_pusat"].includes(
        requester.role
      )
    ) {
      return respond({
        error: "Hanya Ketua Ranting atau pengurus pusat yang boleh membuat akun pengurus",
      }, 403);
    }

    const body = await req.json();

    const username = String(body.username || "")
      .trim()
      .toLowerCase();

    const fullName = String(body.full_name || "").trim();
    const password = String(body.password || "");
    const role = String(body.role || "");
    const locationIds = Array.isArray(body.location_ids)
      ? [...new Set(body.location_ids)]
      : [];

    if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
      return respond({ error: "Username harus 3-40 karakter dan hanya memakai huruf kecil, angka, titik, garis bawah, atau tanda hubung" }, 400);
    }

    if (!fullName || fullName.length > 120) {
      return respond({ error: "Nama lengkap wajib diisi" }, 400);
    }

    if (password.length < 8) {
      return respond({ error: "Kata sandi minimal 8 karakter" }, 400);
    }

    if (!["sekretaris", "pelatih", "bendahara"].includes(role)) {
      return respond({ error: "Jabatan tidak valid" }, 400);
    }

    if (locationIds.length === 0) {
      return respond({ error: "Pilih minimal satu lokasi tugas" }, 400);
    }

    const { data: locations, error: locationError } =
      await adminClient
        .from("locations")
        .select("id")
        .in("id", locationIds)
        .eq("is_active", true);

    if (
      locationError ||
      !locations ||
      locations.length !== locationIds.length
    ) {
      return respond({ error: "Ada lokasi yang tidak ditemukan atau tidak aktif" }, 400);
    }

    const email = `${username}@ikspi.local`;

    const { data: created, error: createError } =
      await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          username,
          full_name: fullName,
        },
      });

    if (createError || !created.user) {
      return respond({
        error: createError?.message || "Gagal membuat akun login",
      }, 400);
    }

    const newUserId = created.user.id;

    const { error: profileError } = await adminClient
      .from("profiles")
      .insert({
        id: newUserId,
        username,
        full_name: fullName,
        role,
        location_id: locationIds[0],
        member_id: null,
        is_active: true,
      });

    if (profileError) {
      await adminClient.auth.admin.deleteUser(newUserId);
      return respond({
        error: "Gagal membuat profil: " + profileError.message,
      }, 500);
    }

    const assignments = locationIds.map((locationId: string) => ({
      profile_id: newUserId,
      location_id: locationId,
      is_active: true,
    }));

    const { error: assignmentError } = await adminClient
      .from("profile_locations")
      .insert(assignments);

    if (assignmentError) {
      await adminClient
        .from("profiles")
        .delete()
        .eq("id", newUserId);

      await adminClient.auth.admin.deleteUser(newUserId);

      return respond({
        error: "Gagal menyimpan lokasi tugas: " + assignmentError.message,
      }, 500);
    }

    return respond({
      success: true,
      message: "Akun pengurus berhasil dibuat",
      username,
      full_name: fullName,
      role,
      location_count: locationIds.length,
    });

  } catch (error) {
    return respond({
      error: error instanceof Error ? error.message : "Terjadi kesalahan server",
    }, 500);
  }
});
        
