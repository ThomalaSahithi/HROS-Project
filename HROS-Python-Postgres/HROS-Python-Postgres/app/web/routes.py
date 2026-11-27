import json as _json
from uuid import UUID, uuid4
from fastapi import APIRouter, Request, Depends, Form, HTTPException
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.templating import Jinja2Templates
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import get_principal
from app.core.auth import authenticate
from app.core.config import settings
from app.services.notifications import get_unread_count
router = APIRouter()
templates = Jinja2Templates(directory='app/web/templates')


def _parse_json(val, default=None):
    if val is None:
        return default
    if isinstance(val, str):
        try:
            return _json.loads(val)
        except Exception:
            return default
    return val


def _safe_float(val, default=None):
    if val is None or isinstance(val, bool):
        return default
    try:
        return float(val)
    except (TypeError, ValueError):
        return default


def _require_uuid(value: str, label: str = 'Resource') -> str:
    try:
        return str(UUID(str(value)))
    except Exception:
        raise HTTPException(404, f'{label} not found')


def _attach_interview_feedback(db: Session, interviews_list: list[dict]) -> list[dict]:
    if not interviews_list:
        return interviews_list
    ids = [str(iv['id']) for iv in interviews_list if iv.get('id')]
    if not ids:
        return interviews_list
    feedback_by_interview: dict[str, dict] = {}
    try:
        fb_rows = db.execute(text("""
            SELECT interview_id, overall_rating, technical_score, communication_score,
                   culture_fit_score, strengths, concerns, recommendation,
                   detailed_notes, submitted_at
            FROM interview_feedback
            WHERE interview_id::text = ANY(:ids)
            ORDER BY submitted_at DESC NULLS LAST
        """), {'ids': ids}).mappings().all()
        for fb in fb_rows:
            iid = str(fb['interview_id'])
            if iid not in feedback_by_interview:
                feedback_by_interview[iid] = dict(fb)
    except Exception:
        feedback_by_interview = {}
    for iv in interviews_list:
        iv['feedback'] = feedback_by_interview.get(str(iv.get('id')))
    return interviews_list


def render(request, name, **ctx):
    ctx.setdefault('display_name', getattr(request.state, 'display_name', None))
    ctx.setdefault('unread_notifications', getattr(request.state, 'unread_notifications', 0))
    return templates.TemplateResponse(request=request, name=name, context={'request': request, **ctx})


def principal(request, db):
    try:
        return get_principal(request=request, db=db)
    except Exception:
        return None


def require_user(request, db):
    p = principal(request, db)
    if not p:
        raise HTTPException(status_code=303, headers={'Location': '/login'})
    request.state.display_name = db.execute(
        text("SELECT COALESCE(c.full_name, u.email) FROM user_credentials u LEFT JOIN candidates c ON c.user_id=u.user_id WHERE u.user_id=:uid"),
        {'uid': p.user_id}
    ).scalar() or p.role.replace('_', ' ').title()
    try:
        request.state.unread_notifications = get_unread_count(db, p.user_id)
    except Exception:
        request.state.unread_notifications = 0
    return p


# ---------------------------------------------------------------------------
# Auth routes
# ---------------------------------------------------------------------------

@router.get('/', response_class=HTMLResponse)
def home(request: Request, db: Session = Depends(get_db)):
    return RedirectResponse('/dashboard' if principal(request, db) else '/login', 303)


@router.get('/login', response_class=HTMLResponse)
def login(request: Request):
    from app.services.captcha import generate as captcha_gen
    token, text = captcha_gen()
    return render(request, 'login.html', error=None, captcha_token=token, captcha_text=text)


@router.post('/login', response_class=HTMLResponse)
def login_post(
    request: Request,
    email: str = Form(...),
    password: str = Form(...),
    captcha: str = Form(""),
    captcha_token: str = Form(""),
    role_hint: str = Form("candidate"),
    db: Session = Depends(get_db),
):
    from app.services.captcha import generate as captcha_gen, validate as captcha_validate
    if not captcha_validate(captcha_token, captcha):
        new_token, new_text = captcha_gen()
        return render(request, 'login.html', error='Invalid captcha. Please try again.',
                      captcha_token=new_token, captcha_text=new_text, role_hint=role_hint)
    user = authenticate(db, email, password)
    if not user:
        new_token, new_text = captcha_gen()
        return render(request, 'login.html', error='Email or password is incorrect.',
                      captcha_token=new_token, captcha_text=new_text, role_hint=role_hint)

    profile_row = db.execute(
        text("SELECT role FROM user_profiles WHERE user_id = :uid AND is_active = true"),
        {'uid': user['user_id']},
    ).mappings().first()
    actual_role = (profile_row['role'] if profile_row else 'candidate').lower()
    is_hr_user = actual_role in {'admin', 'hr_manager', 'recruiter'}
    hint = (role_hint or 'candidate').strip().lower()

    if hint == 'admin' and not is_hr_user:
        new_token, new_text = captcha_gen()
        return render(
            request,
            'login.html',
            error='This email belongs to a Candidate account. Switch to Candidate or register as Admin.',
            captcha_token=new_token,
            captcha_text=new_text,
            role_hint='admin',
        )
    if hint == 'candidate' and is_hr_user:
        new_token, new_text = captcha_gen()
        return render(
            request,
            'login.html',
            error='This email belongs to an Admin / HR account. Switch to the Admin tab to sign in.',
            captcha_token=new_token,
            captcha_text=new_text,
            role_hint='candidate',
        )

    proto = (request.headers.get('x-forwarded-proto') or '').lower()
    origin = (request.headers.get('origin') or '').lower()
    is_https = 'https' in proto or origin.startswith('https://') or request.url.scheme == 'https'

    response = RedirectResponse('/dashboard', 303)
    response.set_cookie(
        'hros_access_token', user['token'],
        httponly=True,
        secure=is_https or settings.environment == 'production',
        samesite='none' if is_https else 'lax',
        max_age=28800,
        path='/',
    )
    return response


@router.post('/logout')
def logout():
    r = RedirectResponse('/login', 303)
    r.delete_cookie('hros_access_token', path='/')
    return r


@router.get('/register', response_class=HTMLResponse)
def register_page(request: Request):
    from app.services.captcha import generate as captcha_gen
    token, text = captcha_gen()
    return render(request, 'register.html', error=None, captcha_token=token, captcha_text=text)


@router.post('/register', response_class=HTMLResponse)
def register_post(
    request: Request,
    full_name: str = Form(...),
    email: str = Form(...),
    password: str = Form(...),
    phone: str = Form(...),
    role: str = Form("candidate"),
    department: str = Form(""),
    db: Session = Depends(get_db)
):
    from app.core.auth import hash_password
    from app.services.captcha import generate as captcha_gen
    phone = phone.strip()
    target_role = 'admin' if role.strip().lower() == 'admin' else 'candidate'
    if len(phone) < 7:
        tok, txt = captcha_gen()
        return render(request, 'register.html', error='Please enter a valid phone number.', captcha_token=tok, captcha_text=txt)
    if len(password) < 12:
        tok, txt = captcha_gen()
        return render(request, 'register.html', error='Password must contain at least 12 characters.', captcha_token=tok, captcha_text=txt)
    if db.execute(text('SELECT 1 FROM user_credentials WHERE lower(email)=lower(:e)'), {'e': email}).first():
        tok, txt = captcha_gen()
        return render(request, 'register.html', error='An account with this email already exists.', captcha_token=tok, captcha_text=txt)
    uid = uuid4()
    cid = uuid4()
    hid = None
    if target_role == 'admin':
        hid = db.execute(text("SELECT id FROM hospitals ORDER BY created_at ASC LIMIT 1")).scalar()
        if not hid:
            hid = uuid4()
            db.execute(text("INSERT INTO hospitals(id,name) VALUES(:id,:name)"), {'id': hid, 'name': department.strip() or 'HROS General Hospital'})
    db.execute(text("INSERT INTO user_profiles(user_id,role,hospital_id) VALUES(:uid,:role,:hid)"), {'uid': uid, 'role': target_role, 'hid': hid})
    db.execute(text('INSERT INTO user_credentials(user_id,email,password_hash) VALUES(:uid,:email,:pw)'), {'uid': uid, 'email': email.strip().lower(), 'pw': hash_password(password)})
    if target_role == 'candidate':
        db.execute(text('INSERT INTO candidates(id,user_id,full_name,email,phone) VALUES(:id,:uid,:name,:email,:phone)'), {'id': cid, 'uid': uid, 'name': full_name.strip(), 'email': email.strip().lower(), 'phone': phone})
    db.commit()
    return RedirectResponse(f'/login?registered=1&role={target_role}', 303)


# ---------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------


@router.get('/dashboard', response_class=HTMLResponse)
def dashboard(request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)
    if p.is_hr:
        s = db.execute(text("""
            SELECT
                count(*) total,
                count(*) FILTER(WHERE a.status='submitted') submitted,
                count(*) FILTER(WHERE a.status='under_review') under_review,
                count(*) FILTER(WHERE a.status='shortlisted') shortlisted,
                count(*) FILTER(WHERE a.status='interview_scheduled') interview_scheduled,
                count(*) FILTER(WHERE a.status='selected') selected,
                count(*) FILTER(WHERE a.status='rejected') rejected
            FROM applications a
            JOIN jobs j ON j.id=a.job_id
            WHERE j.hospital_id=:hid
        """), {'hid': p.hospital_id}).mappings().one()
        jobs = db.execute(text("""
            SELECT j.id, j.title, j.department, j.status,
                   (SELECT count(*) FROM applications a WHERE a.job_id=j.id) applications
            FROM jobs j
            WHERE j.hospital_id=:hid
            ORDER BY created_at DESC LIMIT 8
        """), {'hid': p.hospital_id}).mappings().all()
        active_jobs = db.execute(
            text("SELECT count(*) FROM jobs WHERE hospital_id=:hid AND status='published'"),
            {'hid': p.hospital_id}
        ).scalar() or 0
    else:
        s = db.execute(text("""
            SELECT
                count(*) total,
                count(*) FILTER(WHERE a.status='submitted') submitted,
                count(*) FILTER(WHERE a.status='under_review') under_review,
                count(*) FILTER(WHERE a.status='shortlisted') shortlisted,
                count(*) FILTER(WHERE a.status='interview_scheduled') interview_scheduled,
                count(*) FILTER(WHERE a.status='selected') selected,
                count(*) FILTER(WHERE a.status='rejected') rejected
            FROM applications a
            JOIN candidates c ON c.id=a.candidate_id
            WHERE c.user_id=:uid
        """), {'uid': p.user_id}).mappings().one()
        jobs = []
        active_jobs = 0
    return render(request, 'dashboard.html', principal=p, summary=dict(s), jobs=jobs, active_jobs=active_jobs)


# ---------------------------------------------------------------------------
# Job Openings (candidate-facing)
# ---------------------------------------------------------------------------

@router.get('/openings', response_class=HTMLResponse)
def openings(request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)
    rows = db.execute(text("""
        SELECT id, title, department, description, qualifications,
               experience_required, employment_type, salary_range
        FROM jobs
        WHERE status='published'
        ORDER BY created_at DESC LIMIT 100
    """)).mappings().all()
    applied_job_ids: set[str] = set()
    if p.role == 'candidate':
        try:
            applied_rows = db.execute(text("""
                SELECT a.job_id
                FROM applications a
                JOIN candidates c ON c.id = a.candidate_id
                WHERE c.user_id = :uid
            """), {'uid': p.user_id}).scalars().all()
            applied_job_ids = {str(jid) for jid in applied_rows}
        except Exception:
            applied_job_ids = set()
    return render(request, 'openings.html', principal=p, jobs=rows, applied_job_ids=applied_job_ids)


@router.post('/openings/{job_id}/apply')
def apply_job(job_id: str, request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)
    if p.role != 'candidate':
        raise HTTPException(403, 'Candidate account required')
    candidate = db.execute(text('SELECT id FROM candidates WHERE user_id=:uid'), {'uid': p.user_id}).scalar()
    job = db.execute(text("SELECT id FROM jobs WHERE id=:id AND status='published'"), {'id': job_id}).scalar()
    if not job:
        raise HTTPException(404, 'Published vacancy not found')
    if not candidate:
        raise HTTPException(400, 'Your candidate profile is incomplete. Please contact HROS support.')
    existing = db.execute(
        text('SELECT id FROM applications WHERE job_id=:job AND candidate_id=:candidate LIMIT 1'),
        {'job': job, 'candidate': candidate}
    ).scalar()
    if existing:
        return RedirectResponse('/openings?notice=already_applied', 303)
    aid = uuid4()
    db.execute(
        text("INSERT INTO applications(id,job_id,candidate_id,status) VALUES(:id,:job,:candidate,'submitted')"),
        {'id': aid, 'job': job, 'candidate': candidate}
    )
    db.commit()
    return RedirectResponse('/openings?notice=application_submitted', 303)


# ---------------------------------------------------------------------------
# HR: Vacancy management
# ---------------------------------------------------------------------------

@router.get('/jobs', response_class=HTMLResponse)
def jobs(request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)
    if not p.is_hr:
        raise HTTPException(403)
    rows = db.execute(text("""
        SELECT j.id, j.title, j.department, j.status,
               count(a.id) apps, j.application_deadline
        FROM jobs j
        LEFT JOIN applications a ON a.job_id=j.id
        WHERE j.hospital_id=:hid
        GROUP BY j.id
        ORDER BY j.created_at DESC
    """), {'hid': p.hospital_id}).mappings().all()
    return render(
        request, 'table.html', principal=p,
        title='Vacancy management',
        subtitle='Create and manage hospital job vacancies.',
        columns=['Title', 'Department', 'Status', 'Applications', 'Deadline'],
        rows=[
            [x['title'], x['department'] or '-', x['status'], x['apps'], x['application_deadline'] or '-',
             f'<a href="/vacancies/{x["id"]}" class="btn-link">View</a>']
            for x in rows
        ],
        form=True,
        link_col=5
    )


@router.post('/jobs')
def create_job(
    request: Request,
    title: str = Form(...),
    department: str = Form(''),
    description: str = Form(''),
    qualifications: str = Form(''),
    experience_required: str = Form(''),
    employment_type: str = Form('Full-time'),
    status: str = Form('draft'),
    db: Session = Depends(get_db)
):
    p = require_user(request, db)
    if not p.is_hr:
        raise HTTPException(403)
    if status not in {'draft', 'published', 'closed'}:
        raise HTTPException(422)
    db.execute(text("""
        INSERT INTO jobs(id,hospital_id,title,department,description,qualifications,experience_required,employment_type,status)
        VALUES(:id,:hid,:title,:dept,:desc,:qual,:exp,:typ,:status)
    """), {
        'id': uuid4(), 'hid': p.hospital_id, 'title': title, 'dept': department,
        'desc': description, 'qual': qualifications, 'exp': experience_required,
        'typ': employment_type, 'status': status
    })
    db.commit()
    return RedirectResponse('/jobs', 303)


# ---------------------------------------------------------------------------
# HR: Recruitment Dashboard
# ---------------------------------------------------------------------------

@router.get('/recruitment', response_class=HTMLResponse)
def recruitment_dashboard(request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)
    if not p.is_hr:
        raise HTTPException(403)

    # Fetch all recruitment stats for the HR's hospital
    stats_row = db.execute(text("""
        SELECT
            count(DISTINCT j.id)                                         AS total_openings,
            count(DISTINCT j.id) FILTER(WHERE j.status='published')      AS active_openings,
            count(a.id)                                                  AS total_applications,
            count(a.id) FILTER(WHERE a.applied_at >= date_trunc('month', now())) AS applications_this_month,
            count(a.id) FILTER(WHERE a.status='under_review')            AS under_review,
            count(a.id) FILTER(WHERE a.status='shortlisted')             AS shortlisted,
            count(a.id) FILTER(WHERE a.status='interview_scheduled')     AS interviews_scheduled,
            count(a.id) FILTER(WHERE a.status='selected')                AS selected,
            count(a.id) FILTER(WHERE a.status='rejected')                AS rejected
        FROM jobs j
        LEFT JOIN applications a ON a.job_id = j.id
        WHERE j.hospital_id = :hid
    """), {'hid': p.hospital_id}).mappings().one()

    # Recent applications for quick view
    recent = db.execute(text("""
        SELECT a.id, c.full_name, j.title, a.status, a.applied_at
        FROM applications a
        JOIN candidates c ON c.id = a.candidate_id
        JOIN jobs j ON j.id = a.job_id
        WHERE j.hospital_id = :hid
        ORDER BY a.applied_at DESC LIMIT 10
    """), {'hid': p.hospital_id}).mappings().all()

    # Jobs for the vacancies table in the template
    jobs = db.execute(text("""
        SELECT j.id, j.title, j.department, j.status,
               (SELECT count(*) FROM applications a WHERE a.job_id = j.id) applications
        FROM jobs j
        WHERE j.hospital_id = :hid
        ORDER BY j.created_at DESC LIMIT 10
    """), {'hid': p.hospital_id}).mappings().all()

    return render(request, 'recruitment_dashboard.html', principal=p,
                  stats=dict(stats_row), recent_applications=list(recent),
                  jobs=list(jobs))


# ---------------------------------------------------------------------------
# HR: Vacancy Detail
# ---------------------------------------------------------------------------

@router.get('/vacancies/{vacancy_id}', response_class=HTMLResponse)
def vacancy_detail(vacancy_id: str, request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)
    if not p.is_hr:
        raise HTTPException(403)
    vacancy_id = _require_uuid(vacancy_id, 'Vacancy')

    job = db.execute(text("""
        SELECT id, title, department, status, employment_type, salary_range,
               description, qualifications, experience_required, application_deadline,
               skills_required, remote_allowed, benefits, created_at, updated_at
        FROM jobs
        WHERE id=:id AND hospital_id=:hid
    """), {'id': vacancy_id, 'hid': p.hospital_id}).mappings().first()

    if not job:
        raise HTTPException(404, 'Vacancy not found')

    # Pipeline stats
    pipeline = db.execute(text("""
        SELECT
            COUNT(*) AS total,
            COUNT(*) FILTER (WHERE status='submitted') submitted,
            COUNT(*) FILTER (WHERE status='under_review') under_review,
            COUNT(*) FILTER (WHERE status='shortlisted') shortlisted,
            COUNT(*) FILTER (WHERE status='interview_scheduled') interview_scheduled,
            COUNT(*) FILTER (WHERE status='selected') selected,
            COUNT(*) FILTER (WHERE status='rejected') rejected
        FROM applications WHERE job_id=:vid
    """), {'vid': vacancy_id}).mappings().first()

    # Latest requirement version
    requirement_row = db.execute(text("""
        SELECT id, version_no, status, criteria, approved_by, approved_at
        FROM job_requirement_versions
        WHERE vacancy_id=:vid AND hospital_id=:hid
        ORDER BY version_no DESC LIMIT 1
    """), {'vid': vacancy_id, 'hid': p.hospital_id}).mappings().first()
    requirement = dict(requirement_row) if requirement_row else None
    if requirement is not None:
        crit = _parse_json(requirement.get('criteria'), [])
        if isinstance(crit, dict):
            crit = crit.get('requirements') or crit.get('criteria') or []
        requirement['criteria'] = crit if isinstance(crit, list) else []

    # Recent applications with match scores
    applications = db.execute(text("""
        SELECT a.id, a.status, a.applied_at,
               c.id AS candidate_id, c.full_name, c.email,
               m.total_score
        FROM applications a
        JOIN candidates c ON c.id=a.candidate_id
        LEFT JOIN LATERAL (
            SELECT total_score FROM candidate_job_matches
            WHERE application_id=a.id AND status='calculated'
            ORDER BY created_at DESC LIMIT 1
        ) m ON true
        WHERE a.job_id=:vid
        ORDER BY m.total_score DESC NULLS LAST, a.applied_at DESC
        LIMIT 50
    """), {'vid': vacancy_id}).mappings().all()

    return render(request, 'vacancy_detail.html', principal=p,
                  job=dict(job), pipeline=dict(pipeline),
                  requirement=requirement,
                  applications=[dict(a) for a in applications])


# ---------------------------------------------------------------------------
# HR: Applications list
# ---------------------------------------------------------------------------

@router.get('/applications', response_class=HTMLResponse)
def applications(request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)
    if p.is_hr:
        rows = db.execute(text("""
            SELECT a.id, c.full_name, c.email, j.title, a.status, a.applied_at,
                   m.total_score AS match_score
            FROM applications a
            JOIN candidates c ON c.id=a.candidate_id
            JOIN jobs j ON j.id=a.job_id
            LEFT JOIN LATERAL (
                SELECT total_score FROM candidate_job_matches
                WHERE application_id=a.id AND status='calculated'
                ORDER BY created_at DESC LIMIT 1
            ) m ON true
            WHERE j.hospital_id=:hid
            ORDER BY a.applied_at DESC
        """), {'hid': p.hospital_id}).mappings().all()
    else:
        rows = db.execute(text("""
            SELECT a.id, c.full_name, c.email, j.title, a.status, a.applied_at,
                   NULL::numeric AS match_score
            FROM applications a
            JOIN candidates c ON c.id=a.candidate_id
            JOIN jobs j ON j.id=a.job_id
            WHERE c.user_id=:uid
            ORDER BY a.applied_at DESC
        """), {'uid': p.user_id}).mappings().all()
    return render(
        request, 'table.html', principal=p,
        title='Applications',
        subtitle='Track recruitment progress.',
        columns=['Candidate', 'Email', 'Vacancy', 'Status', 'Applied', 'Match', 'Detail'],
        rows=[
            [
                x['full_name'], x['email'] or '-', x['title'], x['status'],
                x['applied_at'].strftime('%d %b %Y') if x['applied_at'] else '-',
                f"{int(x['match_score'])}%" if x['match_score'] is not None else '-',
                f'<a href="/applications/{x["id"]}" class="btn-link">View</a>',
            ]
            for x in rows
        ],
        form=False,
        link_col=6
    )


# ---------------------------------------------------------------------------
# Application detail (HR + candidate)
# ---------------------------------------------------------------------------

@router.get('/applications/{application_id}', response_class=HTMLResponse)
def application_detail(application_id: str, request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)
    application_id = _require_uuid(application_id, 'Application')

    # Access control
    row = db.execute(text("""
        SELECT a.id, a.job_id, a.status, a.applied_at, a.updated_at,
               j.title AS job_title, j.department, j.hospital_id,
               c.id AS candidate_id, c.full_name AS candidate_name, c.email AS candidate_email,
               c.user_id AS candidate_user_id
        FROM applications a
        JOIN jobs j ON j.id=a.job_id
        JOIN candidates c ON c.id=a.candidate_id
        WHERE a.id=:id
    """), {'id': application_id}).mappings().first()

    if not row:
        raise HTTPException(404, 'Application not found')

    if p.is_hr and str(row['hospital_id']) != str(p.hospital_id):
        raise HTTPException(403, 'Access denied')
    if not p.is_hr and str(row['candidate_user_id']) != str(p.user_id):
        raise HTTPException(403, 'Access denied')

    # Resume
    resume = db.execute(text("""
        SELECT id, filename, status, uploaded_at
        FROM candidate_resumes
        WHERE application_id=:aid
        ORDER BY uploaded_at DESC LIMIT 1
    """), {'aid': application_id}).mappings().first()

    # Extracted profile from resume parsing
    profile = None
    if resume:
        parsed = db.execute(text("""
            SELECT extracted_json, warnings, processed_at
            FROM resume_parsing_results
            WHERE resume_id=:rid
            ORDER BY processed_at DESC LIMIT 1
        """), {'rid': resume['id']}).mappings().first()
        if parsed and parsed['extracted_json']:
            ej = _parse_json(parsed['extracted_json'], {})
            if isinstance(ej, dict):
                profile = ej.get('profile', ej)
                if not isinstance(profile, dict):
                    profile = ej

    # Candidate skills with verification status
    candidate_skills = db.execute(text("""
        SELECT id, skill_key, display_name, evidence, verification_status
        FROM candidate_skills
        WHERE candidate_id=:cid
        ORDER BY display_name
    """), {'cid': row['candidate_id']}).mappings().all()

    # Match score
    match_row = db.execute(text("""
        SELECT total_score, component_scores, gaps, warnings, created_at
        FROM candidate_job_matches
        WHERE application_id=:aid AND status='calculated'
        ORDER BY created_at DESC LIMIT 1
    """), {'aid': application_id}).mappings().first()
    match = dict(match_row) if match_row else None
    if match:
        match['total_score'] = _safe_float(match.get('total_score'), 0.0)
        match['component_scores'] = _parse_json(match.get('component_scores'), {}) or {}
        match['gaps'] = _parse_json(match.get('gaps'), {}) or {}
        match['warnings'] = _parse_json(match.get('warnings'), []) or []

    # Screening
    screening_row = db.execute(text("""
        SELECT id, status, submitted_at, evaluation
        FROM candidate_screenings
        WHERE application_id=:aid
        ORDER BY submitted_at DESC NULLS LAST LIMIT 1
    """), {'aid': application_id}).mappings().first()
    screening = dict(screening_row) if screening_row else None
    if screening:
        screening['evaluation'] = _parse_json(screening.get('evaluation'), {})

    # Interviews (plus submitted feedback for HR)
    interview_rows = db.execute(text("""
        SELECT id, interview_round, scheduled_at, duration_minutes,
               interview_mode, meeting_link, location, interview_status
        FROM hros_interviews
        WHERE application_id=:aid
        ORDER BY scheduled_at ASC
    """), {'aid': application_id}).mappings().all()
    interviews_list = [dict(iv) for iv in interview_rows]
    if p.is_hr:
        interviews_list = _attach_interview_feedback(db, interviews_list)

    # Timeline
    timeline = db.execute(text("""
        SELECT action, before_state, after_state, reason, created_at
        FROM recruitment_audit_logs
        WHERE entity_type='application' AND entity_id=:aid
        ORDER BY created_at ASC
    """), {'aid': application_id}).mappings().all()

    return render(
        request, 'application_detail.html', principal=p,
        app=dict(row),
        resume=dict(resume) if resume else None,
        profile=profile,
        candidate_skills=[dict(s) for s in candidate_skills],
        match=match,
        screening=screening,
        interviews=interviews_list,
        timeline=[dict(t) for t in timeline],
    )


# ---------------------------------------------------------------------------
# HR: Candidate directory
# ---------------------------------------------------------------------------

@router.get('/candidates', response_class=HTMLResponse)
def candidates(request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)
    if not p.is_hr:
        raise HTTPException(403)
    rows = db.execute(text("""
        SELECT DISTINCT c.id, c.full_name, c.email, c.phone, c.qualifications, c.experience_years
        FROM candidates c
        JOIN applications a ON a.candidate_id=c.id
        JOIN jobs j ON j.id=a.job_id
        WHERE j.hospital_id=:hid
        ORDER BY c.full_name
    """), {'hid': p.hospital_id}).mappings().all()
    return render(
        request, 'table.html', principal=p,
        title='Candidate directory',
        subtitle='Candidates who applied to your vacancies.',
        columns=['Name', 'Email', 'Phone', 'Qualifications', 'Experience', 'Profile'],
        rows=[
            [x['full_name'], x['email'] or '-', x['phone'] or '-',
             x['qualifications'] or '-', x['experience_years'] or '-',
             f'<a href="/candidates/{x["id"]}" class="btn-link">View</a>']
            for x in rows
        ],
        form=False,
        link_col=5
    )


# ---------------------------------------------------------------------------
# HR: Candidate Detail
# ---------------------------------------------------------------------------

@router.get('/candidates/{candidate_id}', response_class=HTMLResponse)
def candidate_detail(candidate_id: str, request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)
    if not p.is_hr:
        raise HTTPException(403)
    candidate_id = _require_uuid(candidate_id, 'Candidate')

    cand_row = db.execute(text("""
        SELECT c.id, c.full_name, c.email, c.phone, c.qualifications,
               c.experience_years, c.user_id, to_jsonb(c) AS cand_json
        FROM candidates c
        JOIN applications a ON a.candidate_id=c.id
        JOIN jobs j ON j.id=a.job_id
        WHERE c.id=:cid AND j.hospital_id=:hid
        LIMIT 1
    """), {'cid': candidate_id, 'hid': p.hospital_id}).mappings().first()

    if not cand_row:
        raise HTTPException(404, 'Candidate not found or access denied')

    cand_json = _parse_json(cand_row.get('cand_json'), {}) or {}
    cand = {
        'id': cand_row['id'],
        'full_name': cand_row['full_name'],
        'email': cand_row['email'],
        'phone': cand_row['phone'],
        'qualifications': cand_row['qualifications'],
        'experience_years': cand_row['experience_years'],
        'user_id': cand_row['user_id'],
        'location': cand_json.get('location') if isinstance(cand_json, dict) else None,
        'linkedin_url': cand_json.get('linkedin_url') if isinstance(cand_json, dict) else None,
        'summary': cand_json.get('summary') if isinstance(cand_json, dict) else None,
    }

    # Skills
    skills = [
        dict(s) for s in db.execute(text("""
            SELECT skill_key, display_name, evidence, verification_status
            FROM candidate_skills
            WHERE candidate_id=:cid
            ORDER BY display_name
        """), {'cid': candidate_id}).mappings().all()
    ]

    # Applications for this hospital
    app_rows = db.execute(text("""
        SELECT a.id, a.status, a.applied_at, j.title AS job_title, m.total_score AS match_score
        FROM applications a
        JOIN jobs j ON j.id=a.job_id
        LEFT JOIN LATERAL (
            SELECT total_score FROM candidate_job_matches
            WHERE application_id=a.id AND status='calculated'
            ORDER BY created_at DESC LIMIT 1
        ) m ON true
        WHERE a.candidate_id=:cid AND j.hospital_id=:hid
        ORDER BY a.applied_at DESC
    """), {'cid': candidate_id, 'hid': p.hospital_id}).mappings().all()
    apps = []
    for a in app_rows:
        ad = dict(a)
        ad['match_score'] = _safe_float(ad.get('match_score'))
        apps.append(ad)

    # Latest resume
    resume_row = db.execute(text("""
        SELECT cr.id, cr.filename, cr.status, cr.uploaded_at,
               rp.extracted_json, rp.warnings AS parse_warnings
        FROM candidate_resumes cr
        JOIN applications a ON a.id=cr.application_id
        JOIN jobs j ON j.id=a.job_id
        LEFT JOIN LATERAL (
            SELECT extracted_json, warnings
            FROM resume_parsing_results
            WHERE resume_id=cr.id
            ORDER BY processed_at DESC LIMIT 1
        ) rp ON true
        WHERE a.candidate_id=:cid AND j.hospital_id=:hid
        ORDER BY cr.uploaded_at DESC LIMIT 1
    """), {'cid': candidate_id, 'hid': p.hospital_id}).mappings().first()
    resume = dict(resume_row) if resume_row else None
    if resume:
        ej = _parse_json(resume.get('extracted_json'), None)
        resume['extracted_json'] = ej if isinstance(ej, dict) else None
        pw = _parse_json(resume.get('parse_warnings'), [])
        if isinstance(pw, str):
            pw = [pw] if pw.strip() else []
        resume['parse_warnings'] = pw if isinstance(pw, list) else []

    # Interviews with submitted feedback
    interview_rows = db.execute(text("""
        SELECT i.id, i.interview_round, i.scheduled_at, i.interview_status,
               i.interview_mode, j.title AS job_title
        FROM hros_interviews i
        JOIN applications a ON a.id=i.application_id
        JOIN jobs j ON j.id=a.job_id
        WHERE a.candidate_id=:cid AND i.hospital_id=:hid
        ORDER BY i.scheduled_at DESC
        LIMIT 10
    """), {'cid': candidate_id, 'hid': p.hospital_id}).mappings().all()
    interviews_list = _attach_interview_feedback(db, [dict(iv) for iv in interview_rows])

    # Latest match for the most recent application
    match = None
    if apps:
        latest_app_id = apps[0]['id']
        match_row = db.execute(text("""
            SELECT total_score, component_scores, gaps, warnings, status
            FROM candidate_job_matches
            WHERE application_id=:aid AND status='calculated'
            ORDER BY created_at DESC LIMIT 1
        """), {'aid': latest_app_id}).mappings().first()
        if match_row:
            match = dict(match_row)
            match['total_score'] = _safe_float(match.get('total_score'), 0.0)
            match['component_scores'] = _parse_json(match.get('component_scores'), {}) or {}
            match['gaps'] = _parse_json(match.get('gaps'), {}) or {}
            mw = _parse_json(match.get('warnings'), [])
            match['warnings'] = mw if isinstance(mw, list) else []

    return render(
        request, 'candidate_detail.html', principal=p,
        candidate=cand,
        skills=skills,
        applications=apps,
        resume=resume,
        match=match,
        interviews=interviews_list,
    )


# ---------------------------------------------------------------------------
# Resume upload (candidate-facing)
# ---------------------------------------------------------------------------

@router.get('/applications/{application_id}/upload-resume', response_class=HTMLResponse)
def resume_upload_page(application_id: str, request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)

    app = db.execute(text("""
        SELECT a.id, a.status, j.title AS job_title, c.user_id AS candidate_user_id
        FROM applications a
        JOIN jobs j ON j.id=a.job_id
        JOIN candidates c ON c.id=a.candidate_id
        WHERE a.id=:aid
    """), {'aid': application_id}).mappings().first()

    if not app:
        raise HTTPException(404, 'Application not found')
    if not p.is_hr and str(app['candidate_user_id']) != str(p.user_id):
        raise HTTPException(403, 'Access denied')

    # Existing resume
    existing = db.execute(text("""
        SELECT id, filename, status, uploaded_at
        FROM candidate_resumes
        WHERE application_id=:aid
        ORDER BY uploaded_at DESC LIMIT 1
    """), {'aid': application_id}).mappings().first()

    return render(
        request, 'resume_upload.html', principal=p,
        app=dict(app),
        existing_resume=dict(existing) if existing else None,
    )


# ---------------------------------------------------------------------------
# HR: Interview list + detail
# ---------------------------------------------------------------------------

@router.get('/interviews', response_class=HTMLResponse)
def interviews(request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)
    if p.is_hr:
        rows = db.execute(text("""
            SELECT i.id, c.full_name, j.title, i.interview_round,
                   i.scheduled_at, i.interview_mode, i.interview_status
            FROM hros_interviews i
            JOIN applications a ON a.id=i.application_id
            JOIN candidates c ON c.id=a.candidate_id
            JOIN jobs j ON j.id=a.job_id
            WHERE i.hospital_id=:hid
            ORDER BY i.scheduled_at DESC
        """), {'hid': p.hospital_id}).mappings().all()
    else:
        rows = db.execute(text("""
            SELECT i.id, c.full_name, j.title, i.interview_round,
                   i.scheduled_at, i.interview_mode, i.interview_status
            FROM hros_interviews i
            JOIN applications a ON a.id=i.application_id
            JOIN candidates c ON c.id=a.candidate_id
            JOIN jobs j ON j.id=a.job_id
            WHERE c.user_id=:uid
            ORDER BY i.scheduled_at DESC
        """), {'uid': p.user_id}).mappings().all()
    return render(
        request, 'table.html', principal=p,
        title='Interview schedule',
        subtitle='Upcoming and previous interviews.',
        columns=['Candidate', 'Vacancy', 'Round', 'Date', 'Mode', 'Status', 'Detail'],
        rows=[
            [
                x['full_name'], x['title'], x['interview_round'],
                x['scheduled_at'].strftime('%d %b %Y %H:%M') if x['scheduled_at'] else '-',
                x['interview_mode'], x['interview_status'],
                f'<a href="/interviews/{x["id"]}" class="btn-link">View</a>',
            ]
            for x in rows
        ],
        form=False,
        link_col=6
    )


@router.get('/interviews/{interview_id}', response_class=HTMLResponse)
def interview_detail(interview_id: str, request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)

    row = db.execute(text("""
        SELECT i.id, i.interview_round, i.scheduled_at, i.duration_minutes,
               i.interview_mode, i.meeting_link, i.location, i.interview_status,
               i.candidate_message, i.application_id, i.hospital_id,
               j.title AS job_title, c.full_name AS candidate_name,
               c.user_id AS candidate_user_id, c.id AS candidate_id
        FROM hros_interviews i
        JOIN applications a ON a.id=i.application_id
        JOIN jobs j ON j.id=a.job_id
        JOIN candidates c ON c.id=a.candidate_id
        WHERE i.id=:id
    """), {'id': interview_id}).mappings().first()

    if not row:
        raise HTTPException(404, 'Interview not found')
    if p.is_hr and str(row['hospital_id']) != str(p.hospital_id):
        raise HTTPException(403)
    if not p.is_hr and str(row['candidate_user_id']) != str(p.user_id):
        raise HTTPException(403)

    # Existing feedback (HR only)
    feedback = None
    if p.is_hr:
        feedback = db.execute(text("""
            SELECT overall_rating, technical_score, communication_score,
                   culture_fit_score, strengths, concerns, recommendation, detailed_notes, submitted_at
            FROM interview_feedback
            WHERE interview_id=:iid
        """), {'iid': interview_id}).mappings().first()

    return render(
        request, 'interview_detail.html', principal=p,
        interview=dict(row),
        feedback=dict(feedback) if feedback else None,
    )


# ---------------------------------------------------------------------------
# HR: Screening management
# ---------------------------------------------------------------------------

@router.get('/screening', response_class=HTMLResponse)
def screening_manage(request: Request, vacancy_id: str | None = None, db: Session = Depends(get_db)):
    p = require_user(request, db)
    if not p.is_hr:
        raise HTTPException(403)

    templates_rows = db.execute(text("""
        SELECT st.id, st.status, j.title AS job_title,
               st.created_at, st.version_no, st.vacancy_id, st.questions,
               (SELECT count(*) FROM screening_questions sq WHERE sq.template_id=st.id) question_count,
               (SELECT count(*) FROM candidate_screenings cs
                JOIN applications a ON a.id=cs.application_id
                WHERE cs.template_id=st.id) responses_count
        FROM screening_templates st
        LEFT JOIN jobs j ON j.id=st.vacancy_id
        WHERE j.hospital_id=:hid
        ORDER BY st.created_at DESC
    """), {'hid': p.hospital_id}).mappings().all()

    # Load candidate screening responses keyed by template_id
    screenings_by_template: dict[str, list[dict]] = {}
    try:
        screening_rows = db.execute(text("""
            SELECT cs.id, cs.template_id, cs.application_id, cs.status,
                   cs.submitted_at, cs.evaluation, c.full_name AS candidate_name
            FROM candidate_screenings cs
            JOIN applications a ON a.id=cs.application_id
            JOIN candidates c ON c.id=a.candidate_id
            JOIN jobs j ON j.id=a.job_id
            WHERE j.hospital_id=:hid
            ORDER BY cs.submitted_at DESC NULLS LAST
            LIMIT 100
        """), {'hid': p.hospital_id}).mappings().all()
        for sc in screening_rows:
            sd = dict(sc)
            ev = _parse_json(sd.get('evaluation'), {})
            sd['score'] = _safe_float(ev.get('score')) if isinstance(ev, dict) else None
            tid = str(sd['template_id'])
            screenings_by_template.setdefault(tid, []).append(sd)
    except Exception:
        screenings_by_template = {}

    templates_list = []
    for t in templates_rows:
        td = dict(t)
        qs = _parse_json(td.get('questions'), [])
        td['questions'] = qs if isinstance(qs, list) else []
        td['screenings'] = screenings_by_template.get(str(td['id']), [])
        templates_list.append(td)

    vacancies = [
        dict(v) for v in db.execute(text("""
            SELECT id, title, department, status
            FROM jobs
            WHERE hospital_id=:hid
            ORDER BY created_at DESC
            LIMIT 200
        """), {'hid': p.hospital_id}).mappings().all()
    ]

    pending_screenings = db.execute(text("""
        SELECT cs.id, cs.status, cs.submitted_at,
               c.full_name AS candidate_name, j.title AS job_title,
               cs.application_id
        FROM candidate_screenings cs
        JOIN applications a ON a.id=cs.application_id
        JOIN candidates c ON c.id=a.candidate_id
        JOIN jobs j ON j.id=a.job_id
        WHERE j.hospital_id=:hid AND cs.status IN ('submitted', 'pending')
        ORDER BY cs.submitted_at DESC NULLS LAST
        LIMIT 20
    """), {'hid': p.hospital_id}).mappings().all()

    return render(
        request, 'screening_manage.html', principal=p,
        templates=templates_list,
        vacancies=vacancies,
        vacancy_id=vacancy_id,
        pending_screenings=[dict(ps) for ps in pending_screenings],
    )


# ---------------------------------------------------------------------------
# Candidate-facing screening form
# ---------------------------------------------------------------------------

@router.get('/screenings/{screening_id}/form', response_class=HTMLResponse)
def screening_form(screening_id: str, request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)

    row = db.execute(text("""
        SELECT s.id, s.application_id, s.status, s.answers,
               s.invited_at, s.submitted_at,
               t.questions, t.vacancy_id,
               j.title AS job_title,
               c.user_id AS candidate_user_id
        FROM candidate_screenings s
        JOIN screening_templates t ON t.id = s.template_id
        JOIN applications a ON a.id = s.application_id
        JOIN jobs j ON j.id = a.job_id
        JOIN candidates c ON c.id = a.candidate_id
        WHERE s.id = :sid
    """), {'sid': screening_id}).mappings().first()

    if not row:
        raise HTTPException(404, 'Screening not found')

    # Access: candidate who owns it, or HR at the hospital
    if not p.is_hr and str(row['candidate_user_id']) != str(p.user_id):
        raise HTTPException(403, 'Access denied')

    questions = row['questions'] or []
    # Strip rubric/max_score from candidate view
    if not p.is_hr:
        questions = [
            {k: v for k, v in q.items() if k not in ('rubric', 'max_score')}
            for q in questions
        ]

    is_readonly = row['status'] in ('submitted', 'completed', 'needs_hr_review')

    return render(
        request, 'screening_form.html', principal=p,
        screening=dict(row),
        questions=questions,
        job_title=row['job_title'],
        is_readonly=is_readonly,
    )


# ---------------------------------------------------------------------------
# Notifications
# ---------------------------------------------------------------------------

@router.get('/notifications', response_class=HTMLResponse)
def notifications(request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)

    notifs = db.execute(text("""
        SELECT id, title, body, notification_type, is_read,
               entity_type, entity_id, created_at
        FROM notifications
        WHERE user_id=:uid
        ORDER BY created_at DESC
        LIMIT 50
    """), {'uid': p.user_id}).mappings().all()

    return render(request, 'notifications.html', principal=p, notifications=notifs)


# ---------------------------------------------------------------------------
# Support / Chat (passthrough)
# ---------------------------------------------------------------------------

@router.get('/support', response_class=HTMLResponse)
def support(request: Request, db: Session = Depends(get_db)):
    p = require_user(request, db)
    return render(request, 'support.html', principal=p)


@router.get('/chat')
def chat(request: Request, db: Session = Depends(get_db)):
    require_user(request, db)
    return RedirectResponse('/dashboard?open_assistant=1', 303)
