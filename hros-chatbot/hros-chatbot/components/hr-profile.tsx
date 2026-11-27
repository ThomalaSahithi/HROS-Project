"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Save, UserRound, BriefcaseBusiness, Phone, Building2 } from "lucide-react";

type HRProfileData = {
  full_name: string;
  email: string;
  phone: string;
  job_title: string;
  department: string;
};

const emptyProfile: HRProfileData = {
  full_name: "",
  email: "",
  phone: "",
  job_title: "",
  department: "",
};

export default function HRProfile() {
  const [profile, setProfile] = useState<HRProfileData>(emptyProfile);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    async function loadProfile() {
      try {
        const response = await fetch("/api/profile/me", {
          cache: "no-store",
        });
        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(result.error || "Unable to load your profile.");
        }

        setProfile({
          ...emptyProfile,
          ...result.profile,
          full_name: result.profile.full_name ?? "",
          email: result.profile.email ?? "",
          phone: result.profile.phone ?? "",
          job_title: result.profile.job_title ?? "",
          department: result.profile.department ?? "",
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to load your profile.");
      } finally {
        setLoading(false);
      }
    }

    void loadProfile();
  }, []);

  function updateField(field: keyof HRProfileData, value: string) {
    setProfile((previous) => ({ ...previous, [field]: value }));
    setSuccess("");
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const response = await fetch("/api/profile/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: profile.full_name.trim() || null,
          phone: profile.phone.trim() || null,
          job_title: profile.job_title.trim() || null,
          department: profile.department.trim() || null,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to save your profile.");
      }

      setSuccess("Your profile was updated successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save your profile.");
    } finally {
      setSaving(false);
    }
  }

  const fields = [
    { key: "full_name" as const, label: "Full name", icon: UserRound, placeholder: "Enter your full name" },
    { key: "phone" as const, label: "Phone number", icon: Phone, placeholder: "Enter your phone number" },
    { key: "job_title" as const, label: "Job title", icon: BriefcaseBusiness, placeholder: "e.g. HR Manager" },
    { key: "department" as const, label: "Department", icon: Building2, placeholder: "e.g. Human Resources" },
  ];

  if (loading) {
    return <p className="rounded-2xl border border-slate-200 bg-white p-8 text-slate-500">Loading your profile...</p>;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wider text-blue-600">Account settings</p>
        <h1 className="mt-2 text-3xl font-bold text-slate-900">My Profile</h1>
        <p className="mt-2 text-sm text-slate-500">Manage your HR account information.</p>
      </div>

      <form onSubmit={saveProfile} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-7 flex items-center gap-4 border-b border-slate-100 pb-6">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-100 text-blue-700">
            <UserRound size={27} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Personal information</h2>
            <p className="text-sm text-slate-500">Keep your contact and work details up to date.</p>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          {fields.map(({ key, label, icon: Icon, placeholder }) => (
            <label key={key} className="block">
              <span className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700">
                <Icon size={16} className="text-slate-400" />
                {label}
              </span>
              <input
                type="text"
                value={profile[key]}
                onChange={(event) => updateField(key, event.target.value)}
                placeholder={placeholder}
                maxLength={200}
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </label>
          ))}

          <label className="block sm:col-span-2">
            <span className="mb-2 block text-sm font-semibold text-slate-700">Email address</span>
            <input
              type="email"
              value={profile.email}
              readOnly
              className="w-full rounded-xl border border-slate-200 bg-slate-100 px-4 py-3 text-sm text-slate-600"
            />
            <span className="mt-2 block text-xs text-slate-500">
              Email changes require a separate verification process.
            </span>
          </label>
        </div>

        {error && <p role="alert" className="mt-5 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {success && <p role="status" className="mt-5 rounded-xl bg-green-50 p-3 text-sm text-green-700">{success}</p>}

        <div className="mt-7 flex justify-end border-t border-slate-100 pt-6">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-600/20 transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Save size={17} />
            {saving ? "Saving..." : "Save Profile"}
          </button>
        </div>
      </form>
    </div>
  );
}
