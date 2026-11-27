
import { NextResponse } from "next/server";
import { hrosFetch } from "@/lib/hros-api";

const JOB_STATUSES = ["draft", "published", "closed"] as const;

const JOB_FIELDS = [
  "title",
  "department",
  "description",
  "qualifications",
  "experience_required",
  "employment_type",
  "salary_range",
  "application_deadline",
] as const;

type JobField = (typeof JOB_FIELDS)[number];

function jsonError(message: string, status: number) {
  return NextResponse.json(
    { success: false, error: message },
    { status }
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJobFields(body: Record<string, unknown>) {
  const title = typeof body.title === "string" ? body.title.trim() : "";

  if (!title || title.length > 150) {
    return "Enter a job title between 1 and 150 characters.";
  }

  const limits: Record<Exclude<JobField, "title" | "application_deadline">, number> = {
    department: 120,
    description: 10000,
    qualifications: 5000,
    experience_required: 300,
    employment_type: 80,
    salary_range: 120,
  };

  for (const field of Object.keys(limits) as Array<keyof typeof limits>) {
    const value = body[field];

    if (value !== undefined && value !== null && typeof value !== "string") {
      return `Invalid value for ${field.replace(/_/g, " ")}.`;
    }

    if (typeof value === "string" && value.trim().length > limits[field]) {
      return `${field.replace(/_/g, " ")} must be ${limits[field]} characters or fewer.`;
    }
  }

  const deadline = body.application_deadline;

  if (deadline !== undefined && deadline !== null && deadline !== "") {
    if (
      typeof deadline !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(deadline) ||
      Number.isNaN(Date.parse(`${deadline}T00:00:00Z`))
    ) {
      return "Enter a valid application deadline.";
    }
  }

  return null;
}

async function readBackendResponse(response: Response) {
  return response.json().catch(() => ({}));
}

export async function GET() {
  try {
    const response = await hrosFetch("/vacancies", { method: "GET" });
    const result = await readBackendResponse(response);

    if (!response.ok) {
      return jsonError(
        result.detail || result.error || "Unable to load hospital job vacancies.",
        response.status
      );
    }

    return NextResponse.json(
      { success: true, jobs: result.jobs ?? [] },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return jsonError("Unable to connect to the HROS backend.", 503);
  }
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();

    if (!isRecord(body)) {
      return jsonError("Invalid vacancy details.", 400);
    }

    const validationError = parseJobFields(body);

    if (validationError) {
      return jsonError(validationError, 400);
    }

    const status = body.status === undefined ? "draft" : body.status;

    if (status !== "draft" && status !== "published") {
      return jsonError(
        "A new vacancy can only be saved as Draft or Published.",
        400
      );
    }

    const response = await hrosFetch("/vacancies", {
      method: "POST",
      body: JSON.stringify({
        ...body,
        status,
      }),
    });

    const result = await readBackendResponse(response);

    if (!response.ok) {
      return jsonError(
        result.detail || result.error || "Unable to create the vacancy.",
        response.status
      );
    }

    return NextResponse.json(result, { status: response.status });
  } catch {
    return jsonError("An unexpected error occurred while creating the vacancy.", 500);
  }
}

export async function PATCH(request: Request) {
  try {
    const body: unknown = await request.json();

    if (!isRecord(body)) {
      return jsonError("Invalid vacancy update.", 400);
    }

    const jobId = body.jobId;

    if (
      typeof jobId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId)
    ) {
      return jsonError("Invalid job ID.", 400);
    }

    if (
      body.status !== undefined &&
      !JOB_STATUSES.includes(body.status as (typeof JOB_STATUSES)[number])
    ) {
      return jsonError("Invalid vacancy status.", 400);
    }

    const updates: Record<string, unknown> = {};

    for (const field of JOB_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(body, field)) {
        updates[field] = body[field];
      }
    }

    if (body.status !== undefined) {
      updates.status = body.status;
    }

    if (Object.keys(updates).length === 0) {
      return jsonError("No vacancy changes were provided.", 400);
    }

    const response = await hrosFetch(`/vacancies/${jobId}`, {
      method: "PATCH",
      body: JSON.stringify(updates),
    });

    const result = await readBackendResponse(response);

    if (!response.ok) {
      return jsonError(
        result.detail || result.error || "Unable to update this vacancy.",
        response.status
      );
    }

    return NextResponse.json(result);
  } catch {
    return jsonError("An unexpected error occurred while updating the vacancy.", 500);
  }
}
