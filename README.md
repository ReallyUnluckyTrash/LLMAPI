curl -X POST http://localhost:3000/changelog -H "Content-Type: application/json" -d "{\"commit\":\"feat(auth): add Google OAuth login\"}"

curl -X POST http://localhost:3000/changelog -H "Content-Type: application/json" -d "{\"commit\":\"feat(auth): add Google OAuth loginnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn\"}"
Retry policy: this app implements its own retries (1s, 2s, 4s + jitter), obeys `Retry-After`, and returns 504 on client-side timeouts.