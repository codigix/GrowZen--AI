"""One meaning of "a review that waits for a reply", for every screen that counts them."""
from ..models import Review

# On the profile now, and no reply of ours or the owner's has reached Google. A draft still waits.
UNANSWERED = (Review.gone_at.is_(None), Review.reply_status != "posted")
