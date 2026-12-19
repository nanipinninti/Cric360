# Commit policy
Use this format on every feature commit, including manual fixes (use HUMAN-01 and Founder for founder work).

    [CTO-01] chore: Establish project rules

    Agent-ID: CTO-01
    Agent-Role: CTO
    Agent-Type: Permanent
    Task-ID: CRIC-1

Permanent pairs are CEO-01 / CEO Office, CTO-01 / CTO, DESIGN-01 / Product Design, QA-01 / QA and HUMAN-01 / Founder. Temporary prefixes WEB, MOB, BE, DB and TEST map to Web, Mobile, Backend, Database and Testing. Append a hyphen and lowercase UUID from uuidgen. Use Temporary as the type. Record actual additional workers via Agent-Contributor and actual reviewers via Reviewed-By-Agent trailers. Labels are declarations, not proof of identity. Keep branches linear. Founder merges via merge commit to retain individual stamps.
