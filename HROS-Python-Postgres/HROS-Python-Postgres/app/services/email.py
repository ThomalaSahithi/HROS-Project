
"""
HROS email service with console and SMTP adapters.
"""

from __future__ import annotations

import logging
import smtplib
from dataclasses import dataclass, field
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr
from typing import Any

from sqlalchemy import text

from app.core.config import settings

logger = logging.getLogger(__name__)


@dataclass
class EmailMessage:
    to: str
    subject: str
    body_text: str
    body_html: str = ""
    from_name: str = field(
        default_factory=lambda: getattr(
            settings,
            "email_from_name",
            "HROS Recruitment",
        )
    )
    reply_to: str | None = field(
        default_factory=lambda: getattr(
            settings,
            "email_reply_to",
            None,
        )
    )


class ConsoleEmailAdapter:
    """Development adapter that prints emails to stdout."""

    def send(self, msg: EmailMessage) -> bool:
        print(
            f"\n{'=' * 60}\n"
            f"[HROS EMAIL] To: {msg.to}\n"
            f"Subject: {msg.subject}\n"
            f"From: {msg.from_name} <{settings.smtp_from}>\n"
            f"{'=' * 60}\n"
            f"{msg.body_text}\n"
            f"{'=' * 60}\n",
            flush=True,
        )
        return True


class SMTPEmailAdapter:
    """Production SMTP adapter."""

    def send(self, msg: EmailMessage) -> bool:
        try:
            mime = MIMEMultipart("alternative")
            mime["Subject"] = msg.subject
            mime["From"] = formataddr(
                (msg.from_name, settings.smtp_from)
            )
            mime["To"] = msg.to

            if msg.reply_to:
                mime["Reply-To"] = msg.reply_to

            mime.attach(
                MIMEText(
                    msg.body_text,
                    "plain",
                    "utf-8",
                )
            )

            if msg.body_html:
                mime.attach(
                    MIMEText(
                        msg.body_html,
                        "html",
                        "utf-8",
                    )
                )

            with smtplib.SMTP(
                settings.smtp_host or "",
                settings.smtp_port,
            ) as server:
                server.ehlo()

                if settings.smtp_port in (587, 2587):
                    server.starttls()
                    server.ehlo()

                if settings.smtp_username and settings.smtp_password:
                    server.login(
                        settings.smtp_username,
                        settings.smtp_password,
                    )

                server.sendmail(
                    settings.smtp_from,
                    [msg.to],
                    mime.as_string(),
                )

            return True

        except Exception:
            logger.exception(
                "SMTP email delivery failed for recipient %s",
                msg.to,
            )
            return False


def get_email_adapter() -> ConsoleEmailAdapter | SMTPEmailAdapter:
    """Return the configured email adapter."""

    if settings.email_provider == "smtp" and settings.smtp_host:
        return SMTPEmailAdapter()

    return ConsoleEmailAdapter()


def send_email(to: str, subject: str, body: str) -> bool:
    """Convenience wrapper to send a plain-text email via the configured adapter."""
    return get_email_adapter().send(
        EmailMessage(
            to=to,
            subject=subject,
            body_text=body,
        )
    )


def _fmt_dt(dt: Any) -> str:
    """Format an interview date and time."""

    if dt is None:
        return "TBD"

    try:
        return dt.strftime("%A, %d %B %Y at %H:%M UTC")
    except (AttributeError, TypeError, ValueError):
        return str(dt)


def _interview_body(
    interview: dict,
    candidate_name: str,
    job_title: str,
    subject_line: str,
) -> tuple[str, str]:
    """Build the plain-text interview email body."""

    mode_line = {
        "online": (
            "Mode: Online\n"
            f"Meeting link: {interview.get('meeting_link') or 'TBD'}"
        ),
        "onsite": (
            "Mode: On-site\n"
            f"Location: {interview.get('location') or 'TBD'}"
        ),
        "phone": "Mode: Phone Interview",
    }.get(
        interview.get("interview_mode"),
        "Mode: TBD",
    )

    body = (
        f"Dear {candidate_name},\n\n"
        f"{subject_line}\n\n"
        f"Position: {job_title}\n"
        f"Round: {interview.get('interview_round') or 'Interview'}\n"
        f"Date & Time: {_fmt_dt(interview.get('scheduled_at'))}\n"
        f"Duration: {interview.get('duration_minutes') or 30} minutes\n"
        f"{mode_line}\n"
    )

    candidate_message = interview.get("candidate_message")

    if candidate_message:
        body += (
            "\nAdditional Information:\n"
            f"{candidate_message}\n"
        )

    body += (
        "\nPlease reply to this email if you have any questions.\n\n"
        "Best regards,\n"
        "HROS Recruitment Team\n"
    )

    return body, ""


def _fetch_interview_email_data(db, interview_id: str):
    """Fetch interview and candidate details for email delivery."""

    return db.execute(
        text(
            """
            SELECT
                i.*,
                c.full_name,
                c.email AS candidate_email,
                j.title AS job_title
            FROM hros_interviews i
            JOIN applications a
                ON a.id = i.application_id
            JOIN candidates c
                ON c.id = a.candidate_id
            JOIN jobs j
                ON j.id = a.job_id
            WHERE i.id = :id
            """
        ),
        {"id": interview_id},
    ).mappings().first()


def send_interview_invitation(
    db,
    interview_id: str,
) -> bool:
    """Send an interview invitation to the candidate."""

    try:
        row = _fetch_interview_email_data(
            db,
            interview_id,
        )

        if not row or not row["candidate_email"]:
            logger.warning(
                "Interview invitation not sent: candidate email missing "
                "for interview %s",
                interview_id,
            )
            return False

        body_text, body_html = _interview_body(
            dict(row),
            row["full_name"],
            row["job_title"],
            (
                "We are pleased to invite you to an interview "
                "for the following position."
            ),
        )

        message = EmailMessage(
            to=row["candidate_email"],
            subject=f"Interview Invitation - {row['job_title']}",
            body_text=body_text,
            body_html=body_html,
        )

        return get_email_adapter().send(message)

    except Exception:
        logger.exception(
            "Interview invitation delivery failed for interview %s",
            interview_id,
        )
        return False


def send_interview_reminder(
    db,
    reminder_id: str,
) -> bool:
    """Send an interview reminder to the candidate."""

    try:
        row = db.execute(
            text(
                """
                SELECT
                    i.*,
                    r.reminder_type,
                    c.full_name,
                    c.email AS candidate_email,
                    j.title AS job_title
                FROM interview_reminders r
                JOIN hros_interviews i
                    ON i.id = r.interview_id
                JOIN applications a
                    ON a.id = i.application_id
                JOIN candidates c
                    ON c.id = a.candidate_id
                JOIN jobs j
                    ON j.id = a.job_id
                WHERE r.id = :id
                """
            ),
            {"id": reminder_id},
        ).mappings().first()

        if not row or not row["candidate_email"]:
            logger.warning(
                "Interview reminder not sent: candidate email missing "
                "for reminder %s",
                reminder_id,
            )
            return False

        hours_map = {
            "24h": "24 hours",
            "1h": "1 hour",
        }

        timeframe = hours_map.get(
            row["reminder_type"],
            row["reminder_type"],
        )

        body_text, body_html = _interview_body(
            dict(row),
            row["full_name"],
            row["job_title"],
            f"This is a reminder that your interview is in {timeframe}.",
        )

        message = EmailMessage(
            to=row["candidate_email"],
            subject=(
                f"Interview Reminder ({timeframe}) - "
                f"{row['job_title']}"
            ),
            body_text=body_text,
            body_html=body_html,
        )

        return get_email_adapter().send(message)

    except Exception:
        logger.exception(
            "Interview reminder delivery failed for reminder %s",
            reminder_id,
        )
        return False


def send_interview_cancellation(
    db,
    interview_id: str,
    reason: str = "",
) -> bool:
    """Send an interview cancellation notification."""

    try:
        row = _fetch_interview_email_data(
            db,
            interview_id,
        )

        if not row or not row["candidate_email"]:
            logger.warning(
                "Interview cancellation not sent: candidate email missing "
                "for interview %s",
                interview_id,
            )
            return False

        body = (
            f"Dear {row['full_name']},\n\n"
            f"We regret to inform you that your interview for the "
            f"{row['job_title']} position scheduled for "
            f"{_fmt_dt(row.get('scheduled_at'))} has been cancelled.\n"
        )

        if reason:
            body += f"\nReason: {reason}\n"

        body += (
            "\nWe will be in touch to reschedule if appropriate.\n\n"
            "Best regards,\n"
            "HROS Recruitment Team\n"
        )

        message = EmailMessage(
            to=row["candidate_email"],
            subject=(
                f"Interview Cancellation - {row['job_title']}"
            ),
            body_text=body,
        )

        return get_email_adapter().send(message)

    except Exception:
        logger.exception(
            "Interview cancellation delivery failed for interview %s",
            interview_id,
        )
        return False
