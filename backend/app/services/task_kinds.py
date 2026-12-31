"""One meaning of "waits for your approval", for every screen that counts it."""
from sqlalchemy import and_, or_

from ..models import AgentTask

# A profile task of an audit or of the onboarding ("Photos (2 of 10+)") is a finding: approving it changes nothing on Google. Only a prepared change can be approved.
GMB_KINDS = ("gbp_post", "review_reply", "profile_edit", "gbp_photo", "keyword_add")  # the same as autopilot.GATED_KINDS
DECISION = and_(AgentTask.kind.in_(GMB_KINDS), or_(AgentTask.kind != "profile_edit", AgentTask.detail["source"].as_string() == "autopilot"))
