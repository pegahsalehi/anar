import { cache } from "react";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const getServerAuthContext = cache(async () => {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      authError,
      profile: null,
      profileError: null,
      supabase,
      user: null,
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("display_name, avatar_id, timezone, week_starts_on, time_format")
    .eq("id", user.id)
    .maybeSingle();

  return {
    authError,
    profile,
    profileError,
    supabase,
    user,
  };
});
