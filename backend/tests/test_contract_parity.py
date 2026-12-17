"""Prevent shared teaching content and migration defaults drifting across languages."""
import json
from pathlib import Path
import subprocess

from lexiguide.catalog import FALLBACKS, TASKS
from lexiguide.config import get_settings
from lexiguide.state import REFLECTION_QUESTIONS


def test_teaching_content_and_default_model_profile_match_frontend_and_legacy():
    root = Path(__file__).resolve().parents[2]
    source = """
      import { TASKS } from './shared/tasks.ts';
      import { REFLECTION_QUESTIONS } from './shared/reflection.ts';
      import { FALLBACKS } from './server/tutor/fallbacks.ts';
      import { loadConfig } from './server/config.ts';
      const c = loadConfig({});
      const profile = Object.fromEntries(['port','tutorModel','judgeModel','materialTutorModel',
        'tutorFallbackModels','judgeFallbackModels','materialTutorFallbackModels',
        'modelAttemptTimeoutMs','turnTimeoutMs'].map(k=>[k,c[k]]));
      console.log(JSON.stringify({tasks:TASKS, reflections:REFLECTION_QUESTIONS, fallbacks:FALLBACKS, profile}));
    """
    process = subprocess.run(["node", "--input-type=module", "-e", source], cwd=root,
                             capture_output=True, text=True, check=True, timeout=10)
    value = json.loads(process.stdout)
    assert value["tasks"] == TASKS
    assert value["fallbacks"] == FALLBACKS
    assert value["reflections"] == list(REFLECTION_QUESTIONS)
    settings = get_settings({})
    assert value["profile"] == {
        "port": settings.port, "tutorModel": settings.tutor_model,
        "judgeModel": settings.judge_model, "materialTutorModel": settings.material_tutor_model,
        "tutorFallbackModels": settings.tutor_fallback_models,
        "judgeFallbackModels": settings.judge_fallback_models,
        "materialTutorFallbackModels": settings.material_tutor_fallback_models,
        "modelAttemptTimeoutMs": settings.model_attempt_timeout_ms,
        "turnTimeoutMs": settings.turn_timeout_ms,
    }
