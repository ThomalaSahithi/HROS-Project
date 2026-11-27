"use client";

import { useState } from "react";
import { useTheme } from "next-themes";
import {
  UserRound,
  Settings,
  Sun,
  Moon,
  Monitor,
  LogOut,
  ChevronDown,
  Check,
} from "lucide-react";
import { LogoutButton } from "@/components/logout-button";

type ProfileMenuProps = {
  name: string;
  email: string;
  role: "candidate" | "hr";
};

export default function ProfileMenu({
  name,
  email,
  role,
}: ProfileMenuProps) {
  const [open, setOpen] = useState(false);
  const { theme, setTheme } = useTheme();

  const themes = [
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
    { value: "system", label: "System", icon: Monitor },
  ];

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label="Open profile and account settings"
        className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 text-left shadow-sm transition hover:bg-slate-50"
      >
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-violet-600 text-sm font-bold text-white">
          <UserRound size={20} aria-hidden="true" />
        </span>
        <span className="hidden max-w-[150px] sm:block">
          <span className="block truncate text-sm font-semibold text-slate-800">
            {name}
          </span>
          <span className="block text-xs capitalize text-slate-500">
            {role === "hr" ? "HR workspace" : "Candidate"}
          </span>
        </span>
        <ChevronDown size={16} className="text-slate-500" />
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label="Close profile menu"
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setOpen(false)}
          />

          <div className="absolute right-0 top-full z-50 mt-3 w-[300px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="bg-gradient-to-r from-blue-600 to-indigo-600 p-5 text-white">
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-white/30 bg-white/20 text-lg font-bold">
                  <UserRound size={20} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="truncate font-semibold">{name}</p>
                  <p className="truncate text-xs text-blue-100">{email}</p>
                  <p className="mt-1 text-xs capitalize text-blue-100">
                    {role === "hr" ? "Human Resources" : "Candidate account"}
                  </p>
                </div>
              </div>
            </div>

            <div className="p-4">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800">
                <UserRound size={16} />
                Profile information
              </div>
              <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
                <p className="text-slate-500">Full name</p>
                <p className="font-medium text-slate-800">{name}</p>
                <p className="pt-1 text-slate-500">Email address</p>
                <p className="break-all font-medium text-slate-800">{email}</p>
              </div>

              <div className="mb-3 mt-5 flex items-center gap-2 text-sm font-semibold text-slate-800">
                <Settings size={16} />
                Appearance
              </div>
              <div className="grid grid-cols-3 gap-2">
                {themes.map((item) => {
                  const Icon = item.icon;
                  const selected = theme === item.value;

                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setTheme(item.value)}
                      className={`relative flex flex-col items-center gap-2 rounded-xl border p-3 text-xs font-medium transition ${
                        selected
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-slate-200 text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <Icon size={18} />
                      {item.label}
                      {selected && (
                        <Check
                          size={12}
                          className="absolute right-1 top-1"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-5 border-t border-slate-100 pt-4">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Account
                </p>
                <LogoutButton />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}