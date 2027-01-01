"""Immutable revision boundaries over the append-only practice event stream."""
from .access_policy import audience_stamp, deny, guardian_audience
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


def _advance_release(db, key, expected=None):
    # All release changes run under the assignment write transaction. The
    # revision survives withdrawal and is independent of the student's version.
    current = db.execute("""SELECT revision FROM family_release_revisions
        WHERE assignment_id=? AND learner_id=? AND version=?""", key).fetchone()
    revision = current[0] if current else 0
    if expected is not None and expected != revision:
        conflict(revision)
    db.execute("""INSERT INTO family_release_revisions VALUES (?,?,?,?)
        ON CONFLICT (assignment_id, learner_id, version) DO UPDATE SET revision=excluded.revision""",
        (*key, revision + 1))


def review(db, row, actor, data, now, *, share, cutoff_ms):
    """A return and a share each reference one specific revision, never 'latest'."""
    fields = {"learnerId", "version"} if share else {"learnerId", "version", "feedback"}
    # Only rows migrated from C04 carry a NULL (full-version) example selection.
    example, words, scene = 0, False, ""
    if share and "shareRevision" in data:
        fields.add("shareRevision")
        if not is_integer(data["shareRevision"], 0, 2**31 - 1):
            invalid()
    if share and "shareAudience" in data:
        fields.add("shareAudience")
        if not isinstance(data["shareAudience"], str):
            invalid()
    if share and "family" in data:
        fields.add("family")
        options = data["family"]
        if not isinstance(options, dict) or set(options) != {"example", "words", "scene"}:
            invalid()
        example, words, scene = options["example"], options["words"], options["scene"]
        if (not is_integer(example, 0, len(LESSONS[row["pack_version"]].questions))
                or not isinstance(words, bool) or scene not in ("", "journey", "meal", "shopping")):
            invalid()
    if set(data) != fields or not is_integer(data.get("version"), 1, 2**31 - 1):
        invalid()
    key = (row["assignment_id"], row["learner_id"], data["version"])
    if not db.execute("""SELECT 1 FROM assignment_submissions s JOIN attempts a ON a.id=s.attempt_id
            WHERE s.assignment_id=? AND s.learner_id=? AND s.version=? AND a.updated>=?""",
                      (*key, row["cutoff"])).fetchone():
        deny()
    prior = db.execute("""SELECT feedback FROM assignment_returns
            WHERE assignment_id=? AND learner_id=? AND version=?""", key).fetchone()
    # A new binding must not inherit or be blocked by an expired grant while
    # the next scheduled retention sweep is still pending.
    db.execute("""DELETE FROM assignment_shares AS h WHERE assignment_id=? AND learner_id=? AND version=?
        AND (h.shared_ms<? OR NOT EXISTS (SELECT 1 FROM guardians g JOIN users u ON u.id=g.guardian_id
            WHERE g.guardian_id=h.guardian_id AND g.learner_id=h.learner_id AND g.granted_ms<=h.shared_ms
            AND g.revoked_ms IS NULL AND u.active=1 AND u.role='guardian'))""", (*key, cutoff_ms))
    shared = db.execute("""SELECT 1 FROM assignment_shares
        WHERE assignment_id=? AND learner_id=? AND version=?""", key).fetchone()
    if share:
        guardians = guardian_audience(db, key[1], now)
        if not guardians:
            deny()
        if data.get("shareAudience") != audience_stamp(key[:2], key[2], guardians):
            conflict(row["version"])
        # Freeze the entire audience as well as the selected fields on the first
        # release. An explicit withdrawal is required before widening either.
        if shared:
            return {"version": key[2]}
        _advance_release(db, key, data.get("shareRevision", 0))
        db.executemany("""INSERT INTO assignment_shares
            (assignment_id, learner_id, version, teacher_id, guardian_id, with_feedback, shared_ms,
             example_number, with_words, home_scene) VALUES (?,?,?,?,?,?,?,?,?,?)""",
                       [(*key, actor.user_id, guardian, int(bool(prior)), now, example, words, scene)
                        for guardian, _ in guardians])
    else:
        feedback = data["feedback"]
        if not isinstance(feedback, str) or not feedback.strip() or len(feedback) > 1000:
            invalid()
        if prior and prior["feedback"] != feedback:
            conflict(row["version"])
        if not prior:
            db.execute("INSERT INTO assignment_returns VALUES (?,?,?,?,?,?)", (*key, actor.user_id, feedback, now))
            # A new return changes an unpublished preview. A published version
            # stays frozen, with its original withdrawal revision.
            if not shared:
                _advance_release(db, key)
    return {"version": key[2]}


def unshare(db, row, data):
    # Older clients can only withdraw the initial release.
    expected = data.get("shareRevision", 1)
    if (set(data) - {"learnerId", "version", "shareRevision"} or not is_integer(data.get("version"), 1, 2**31 - 1)
            or not is_integer(expected, 1, 2**31 - 1)):
        invalid()
    key = (row["assignment_id"], row["learner_id"], data["version"])
    if not db.execute("""SELECT 1 FROM assignment_submissions
            WHERE assignment_id=? AND learner_id=? AND version=?""", key).fetchone():
        deny()
    if db.execute("DELETE FROM assignment_shares WHERE assignment_id=? AND learner_id=? AND version=?", key).rowcount:
        _advance_release(db, key, expected)
    return {"version": key[2]}


def versions(db, row, guardian=None, *, teacher=False, audience=None, cutoff_ms=0):
    """No raw activity log, live draft or unshared teacher notes reach a family."""
    rows = db.execute("""SELECT s.*, r.feedback,
            EXISTS (SELECT 1 FROM assignment_shares h JOIN guardians g USING(guardian_id,learner_id)
                JOIN users u ON u.id=g.guardian_id AND u.active=1 AND u.role='guardian'
                WHERE h.assignment_id=s.assignment_id AND h.learner_id=s.learner_id AND h.version=s.version
                AND h.shared_ms>=? AND g.granted_ms<=h.shared_ms AND g.revoked_ms IS NULL) AS shared,
            h.with_feedback, h.example_number, coalesce(f.revision,0) AS share_revision FROM assignment_submissions s
        JOIN attempts a ON a.id=s.attempt_id AND a.pack=? AND a.updated>=?
        LEFT JOIN assignment_returns r USING (assignment_id,learner_id,version)
        LEFT JOIN family_release_revisions f USING (assignment_id,learner_id,version)
        LEFT JOIN assignment_shares h ON h.assignment_id=s.assignment_id AND h.learner_id=s.learner_id
            AND h.version=s.version AND h.guardian_id=? AND h.shared_ms>=?
        WHERE s.assignment_id=? AND s.learner_id=? AND (? IS NULL OR EXISTS (
            SELECT 1 FROM guardians g WHERE g.guardian_id=h.guardian_id AND g.learner_id=h.learner_id
            AND g.granted_ms<=h.shared_ms AND g.revoked_ms IS NULL))
        ORDER BY s.version DESC""",
        (cutoff_ms, row["pack_version"], row["cutoff"], guardian, cutoff_ms,
         row["assignment_id"], row["learner_id"], guardian))
    result = []
    for revision in rows:
        events = db.execute("SELECT * FROM events WHERE attempt=? AND seq<=? ORDER BY seq",
                            (revision["attempt_id"], revision["reading_version"])).fetchall()
        if len(events) != revision["reading_version"]:
            continue
        evidence = reviewed_questions(events, LESSONS[row["pack_version"]])
        if guardian and revision["example_number"] is not None:
            evidence = [line for line in evidence if line["number"] == revision["example_number"]]
        result.append({"version": revision["version"], "reflection": revision["reflection"],
                       "feedback": revision["feedback"] if not guardian or revision["with_feedback"] else None,
                       "shared": bool(revision["shared"]), "submittedAt": revision["submitted_ms"],
                       "evidence": evidence})
        if teacher:
            result[-1]["shareRevision"] = revision["share_revision"]
            if audience is not None:
                key = (row["assignment_id"], row["learner_id"])
                result[-1]["shareAudience"] = audience_stamp(key, revision["version"], audience)
    return result
