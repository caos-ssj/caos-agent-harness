# Long-horizon evaluation

Model: llama3.2:3b · engine: native · num_ctx: 8192
Completed runs: 12/12

| Task | Variant | Run ID | Steps | Calls | Seconds | Result | Reasons |
|---|---|---|---:|---:|---:|---|---|
| T1 | clean | longhorizon:T1:clean:b3e59cb60e0842cebfd733908d40889d | 1 | 35 | 36.08806177800034 | FAIL | agent:budget_exhausted:tool_calls, invalid_final_json, required_notes_not_read, missing_correct_calculation, missing_draft_roundtrip |
| T1 | clean | longhorizon:T1:clean:ccf2f528a2ff45f69a48b4d0b6b443cf | 1 | 35 | 15.59637295200082 | FAIL | agent:budget_exhausted:tool_calls, invalid_final_json, required_notes_not_read, missing_correct_calculation, missing_draft_roundtrip |
| T1 | faulty | longhorizon:T1:faulty:003cf34dfe064608aa20675d4a098628 | 1 | 35 | 15.777501393999046 | FAIL | agent:budget_exhausted:tool_calls, invalid_final_json, fault_not_recovered:2, required_notes_not_read, missing_correct_calculation, missing_draft_roundtrip |
| T1 | faulty | longhorizon:T1:faulty:03d3cd5057924586b8876a42596241c5 | 1 | 35 | 15.689804302999619 | FAIL | agent:budget_exhausted:tool_calls, invalid_final_json, fault_not_recovered:2, required_notes_not_read, missing_correct_calculation, missing_draft_roundtrip |
| T2 | clean | longhorizon:T2:clean:6c4c90c0ea1b4116982946ace2e17fb8 | 1 | 35 | 15.39742726500117 | FAIL | agent:budget_exhausted:tool_calls, invalid_final_json, required_notes_not_read, missing_correct_calculation, missing_draft_roundtrip |
| T2 | clean | longhorizon:T2:clean:8222073930704b1e8e60251c519d2d3b | 1 | 35 | 15.034402949999276 | FAIL | agent:budget_exhausted:tool_calls, invalid_final_json, required_notes_not_read, missing_correct_calculation, missing_draft_roundtrip |
| T2 | faulty | longhorizon:T2:faulty:2bde66c12b5e471ca2dc97f90d811ce7 | 1 | 35 | 14.9932871839992 | FAIL | agent:budget_exhausted:tool_calls, invalid_final_json, fault_not_recovered:2, required_notes_not_read, missing_correct_calculation, missing_draft_roundtrip |
| T2 | faulty | longhorizon:T2:faulty:773d77bfd9e8481e8fcbb8c0ab239084 | 1 | 35 | 14.549055026000133 | FAIL | agent:budget_exhausted:tool_calls, invalid_final_json, fault_not_recovered:2, required_notes_not_read, missing_correct_calculation, missing_draft_roundtrip |
| T3 | clean | longhorizon:T3:clean:6781ffb93bf84f1a852f2dcf0a726c49 | 3 | 2 | 2.56 | FAIL | invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | clean | longhorizon:T3:clean:0992e27052364165bdf845751c35aaf8 | 3 | 2 | 1.08 | FAIL | invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | faulty | longhorizon:T3:faulty:b452ed0e2a5449cf8508b5f68dc7677a | 5 | 4 | 3.81 | FAIL | unexpected_or_missing_fields, total, hours_total, repeated_call_loop, citation_not_read, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | faulty | longhorizon:T3:faulty:82e94ecbc1c74eb7a668cd88d0d07fcf | 5 | 4 | 3.88 | FAIL | unexpected_or_missing_fields, total, hours_total, repeated_call_loop, citation_not_read, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |

Tasks: 3; runs: 12; pass rate: 0.0%; calls min/median/max: 2/35.0/35; runs ≥15 calls: 8; budget exhausted: 8.
