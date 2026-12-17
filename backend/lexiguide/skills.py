"""Read-only, phase-scoped teaching skills with strict filesystem boundaries."""
from dataclasses import dataclass
from pathlib import Path
import re


@dataclass(frozen=True)
class Skill:
    name: str
    description: str
    phase: str
    load: str
    difficulty: str
    body: str


class SkillRegistry:
    def __init__(self, directory):
        root = Path(directory).resolve(strict=True)
        self.skills = []
        fields = {"name", "description", "phase", "load", "difficulty"}
        for entry in sorted(root.iterdir()):
            if entry.is_symlink():
                raise ValueError(f"技能目录不接受符号链接：{entry.name}")
            if not entry.is_dir():
                continue
            file = entry / "SKILL.md"
            if file.is_symlink():
                raise ValueError(f"技能文件不接受符号链接：{entry.name}")
            resolved = file.resolve(strict=True)
            if not resolved.is_relative_to(root):
                raise ValueError("技能路径越界")
            match = re.fullmatch(r"---\r?\n(.*?)\r?\n---\r?\n(.*)", file.read_text(encoding="utf-8-sig"), re.S)
            if not match:
                raise ValueError(f"技能 {entry.name} 缺少 frontmatter")
            meta = {}
            for line in match[1].splitlines():
                if not line.strip() or line.strip().startswith("#"):
                    continue
                pair = re.fullmatch(r"([a-z]+):\s*(.*?)\s*", line)
                if not pair or pair[1] not in fields or pair[1] in meta:
                    raise ValueError(f"技能 {entry.name} 字段非法或重复")
                value = re.sub(r"\s+#.*$", "", pair[2]).strip()
                if not value or re.match(r"[>|\[\]{&*!]", value):
                    raise ValueError(f"技能 {entry.name} 仅支持单行标量")
                if len(value) >= 2 and value[0] in "\"'" and value[-1] == value[0]:
                    value = value[1:-1]
                meta[pair[1]] = value
            if (set(meta) != fields or meta.get("name") != entry.name or not re.fullmatch(r"[a-z][a-z0-9-]*", meta.get("name", ""))
                or meta.get("phase") not in {"goal", "chat", "reflection", "all"} or meta.get("load") not in {"always", "on-demand"}
                or meta.get("difficulty") not in {"any", "standard", "harder", "simpler"} or not match[2].strip()):
                raise ValueError(f"技能 {entry.name} 配置非法或缺字段")
            self.skills.append(Skill(**meta, body=match[2].strip()))
        if not self.skills:
            raise ValueError("技能目录为空")

    def for_phase(self, phase, difficulty, load):
        return [skill for skill in self.skills if skill.phase in {phase, "all"} and skill.difficulty in {difficulty, "any"} and skill.load == load]

    def load(self, name, phase, difficulty):
        for skill in self.for_phase(phase, difficulty, "on-demand"):
            if skill.name == name:
                return skill.body
        raise ValueError("技能不存在或当前阶段/难度不允许加载")


def load_skills(directory):
    return SkillRegistry(directory)
