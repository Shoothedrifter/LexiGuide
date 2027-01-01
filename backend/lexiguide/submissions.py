"""Immutable revision boundaries over the append-only practice event stream."""
from .access_policy import deny
from .consents import is_guardian
from .contracts import is_integer, is_uuid
from .errors import ApiError
from .evidence_reading import invalid, question_state, reviewed_questions
from .reading_lessons import LESSONS


def conflict(version):
    raise ApiError(409, "VERSION_CONFLICT", "Refresh to check the latest work before resubmitting.", version)


def submit(db, row, data, now):
    from .pack_catalog import practice_versions

    key = (row["assignment_id"], row["learner_id"])
    attempt = data.get("attemptId", row["attempt_id"])
    expected, request = data.get("expectedVersion"), data.get("requestId")
    reflection = data.get("reflection", "")
    if (set(data) - {"expectedVersion", "requestId", "attemptId", "readingVersion", "reflection"}
            or not is_uuid(request) or not is_integer(expected, 0, 2**31 - 1)
            or not isinstance(reflection, str) or len(reflection) > 1000
            or ("readingVersion" in data and not is_integer(data["readingVersion"], 0))
            or ("attemptId" in data) != ("readingVersion" in data)):
        invalid()
    if not row["attempt_id"] or not is_uuid(attempt):
        deny()
    prior = db.execute("""SELECT * FROM assignment_submissions
        WHERE assignment_id=? AND learner_id=? AND request_id=?""", (*key, request)).fetchone()
    if prior:
        if (prior["version"] != expected + 1 or prior["reflection"] != reflection
                or ("attemptId" in data and (prior["attempt_id"], prior["reading_version"]) !=
                    (attempt, data["readingVersion"]))):
            raise ApiError(409, "IDEMPOTENCY_CONFLICT", "This request has already been used.")
        return {"version": prior["version"]}
    if attempt != row["attempt_id"] or row["pack_version"] not in practice_versions():
        deny()
    events = db.execute("SELECT * FROM events WHERE attempt=? ORDER BY seq", (attempt,)).fetchall()
    version = row["version"]
    if data.get("readingVersion", len(events)) != len(events):
        conflict(version)
    # Two devices can send the same work with different request IDs.
    if db.execute("""SELECT 1 FROM assignment_submissions WHERE assignment_id=? AND learner_id=?
            AND version=? AND attempt_id=? AND reading_version=? AND reflection=?""",
                  (*key, version, attempt, len(events), reflection)).fetchone():
        return {"version": version}
    if expected != version:
        conflict(version)
    if question_state(events, LESSONS[row["pack_version"]])[1] != "done":
        invalid("Finish the assigned reading before submitting.")
    version += 1
    db.execute("INSERT INTO assignment_submissions VALUES (?,?,?,?,?,?,?,?)",
               (*key, version, request, attempt, len(events), reflection, now))
    db.execute("UPDATE assignment_recipients SET version=? WHERE assignment_id=? AND learner_id=?",
               (version, *key))
    return {"version": version}


def review(db, row, actor, data, now, *, share):
    """A return and a share each reference one specific revision, never 'latest'."""
    fields = {"learnerId", "version"} if share else {"learnerId", "version", "feedback"}
    if set(data) != fields or not is_integer(data.get("version"), 1, 2**31 - 1):
        invalid()
    key = (row["assignment_id"], row["learner_id"], data["version"])
    if not db.execute("""SELECT 1 FROM assignment_submissions s JOIN attempts a ON a.id=s.attempt_id
            WHERE s.assignment_id=? AND s.learner_id=? AND s.version=? AND a.updated>=?""",
                      (*key, row["cutoff"])).fetchone():
        deny()
    prior = db.execute("""SELECT feedback FROM assignment_returns
            WHERE assignment_id=? AND learner_id=? AND version=?""", key).fetchone()
    if share:
        guardians = [g[0] for g in db.execute("SELECT guardian_id FROM guardians WHERE learner_id=?", (key[1],))
                     if is_guardian(db, g[0], key[1], now)]
        if not guardians:
            deny()
        # A later edit, return or new guardian cannot change an existing share.
        db.executemany("""INSERT INTO assignment_shares VALUES (?,?,?,?,?,?,?)
            ON CONFLICT(assignment_id, learner_id, version, guardian_id) DO NOTHING""",
                       [(*key, actor.user_id, guardian, int(bool(prior)), now) for guardian in guardians])
    else:
        feedback = data["feedback"]
        if not isinstance(feedback, str) or not feedback.strip() or len(feedback) > 1000:
            invalid()
        if prior and prior["feedback"] != feedback:
            conflict(row["version"])
        if not prior:
            db.execute("INSERT INTO assignment_returns VALUES (?,?,?,?,?,?)", (*key, actor.user_id, feedback, now))
    return {"version": key[2]}


def versions(db, row, guardian=None):
    """No raw activity log, live draft or unshared teacher notes reach a family."""
    rows = db.execute("""SELECT s.*, r.feedback,
            EXISTS (SELECT 1 FROM assignment_shares h WHERE h.assignment_id=s.assignment_id
                AND h.learner_id=s.learner_id AND h.version=s.version) AS shared,
            h.with_feedback FROM assignment_submissions s
        JOIN attempts a ON a.id=s.attempt_id AND a.pack=? AND a.updated>=?
        LEFT JOIN assignment_returns r USING (assignment_id,learner_id,version)
        LEFT JOIN assignment_shares h ON h.assignment_id=s.assignment_id AND h.learner_id=s.learner_id
            AND h.version=s.version AND h.guardian_id=?
        WHERE s.assignment_id=? AND s.learner_id=? AND (? IS NULL OR EXISTS (
            SELECT 1 FROM guardians g WHERE g.guardian_id=h.guardian_id AND g.learner_id=h.learner_id
            AND g.granted_ms<=h.shared_ms AND g.revoked_ms IS NULL))
        ORDER BY s.version DESC""",
        (row["pack_version"], row["cutoff"], guardian, row["assignment_id"], row["learner_id"], guardian))
    result = []
    for revision in rows:
        events = db.execute("SELECT * FROM events WHERE attempt=? AND seq<=? ORDER BY seq",
                            (revision["attempt_id"], revision["reading_version"])).fetchall()
        if len(events) != revision["reading_version"]:
            continue
        result.append({"version": revision["version"], "reflection": revision["reflection"],
                       "feedback": revision["feedback"] if not guardian or revision["with_feedback"] else None,
                       "shared": bool(revision["shared"]), "submittedAt": revision["submitted_ms"],
                       "evidence": reviewed_questions(events, LESSONS[row["pack_version"]])})
    return result
