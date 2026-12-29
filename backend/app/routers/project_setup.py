"""GET /businesses/{id}/setup: the project's setup checklist and how its kind of website is connected (services/project_setup.py).
The connection itself is made with the existing endpoints: site-integration (detect, WordPress, Shopify, Ghost) and site-changes/connect-files (GitHub, GitLab, Netlify, FTP, SFTP)."""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import get_business
from ..models import Business
from ..services import project_setup

router = APIRouter(prefix="/businesses/{business_id}/setup", tags=["project-setup"])


@router.get("")
def setup(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    return project_setup.checklist(db, b)
