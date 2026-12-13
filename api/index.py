"""
Vercel entry point. Vercel runs every file in api/ as a serverless Python function; vercel.json
sends all /api/... requests here, and FastAPI still sees the original path (e.g. /api/state).
The website itself (frontend/dist) is served by Vercel's CDN, not by this function.
"""
import os
import sys

# make the project root importable, so "backend" is found like when running locally
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.main import app  # noqa: E402  (FastAPI app; Vercel looks for "app")
