# Alumni Reference Workbook — Validation & Profiling Report

- **Source File:** `Jotana Alumni Data Collection (2).xlsx`
- **SHA-256:** `764edbe47c12ca2a1303ca057df04e24c17c0d4a65342195d504f874aa8f1c6e`
- **Worksheet:** `Alumnidata`
- **Data Rows:** **1422** | **Columns:** **19**
- **Generated:** 2026-12-23T08:53:07.848Z
- **Policy:** Non-PII report — raw phone numbers and personal names are intentionally redacted. Original workbook untouched.

## Blank Counts Per Column
| # | Column | Blank Count | % Blank |
| --- | --- | --- | --- |
| 1 | Timestamp | 0 | 0.0% |
| 2 | Full Name | 0 | 0.0% |
| 3 | Country Code | 0 | 0.0% |
| 4 | Mobile / WhatsApp Number | 0 | 0.0% |
| 5 | Full Number | 0 | 0.0% |
| 6 | Birth Place / Native Place | 0 | 0.0% |
| 7 | Current Address | 0 | 0.0% |
| 8 | GR Number | 1287 | 90.5% |
| 9 | School | 243 | 17.1% |
| 10 | Last Study Year | 357 | 25.1% |
| 11 | Year of Birth | 278 | 19.5% |
| 12 | Highest Educational Qualification | 358 | 25.2% |
| 13 | Current Village / City | 505 | 35.5% |
| 14 | Email ID | 631 | 44.4% |
| 15 | Current Occupation / Job / Business | 513 | 36.1% |
| 16 | Different WhatsApp Number | 672 | 47.3% |
| 17 | Reunion Attendance Intention | 374 | 26.3% |
| 18 | Additional Information / Note | 1311 | 92.2% |
| 19 | Source | 0 | 0.0% |

## Duplicate & Data Quality Signals
- **Unique normalized E.164 phones:** 1124
- **Repeated phone groups (may be shared family mobiles):** **231** groups (**514** rows)
- **Exact same normalized phone + exact normalized name clusters:** **135** groups
- **Invalid/fallback phones:** 47 rows
- **Last Study Year outliers / non-4-digit (outside 1930–2026):** **72** rows (first 20 row numbers: 5, 275, 330, 364, 588, 618, 738, 742, 743, 756, 757, 770, 771, 782, 810, 823, 825, 827, 829, 830)
- **Year of Birth outliers / non-4-digit (outside 1920–2025):** **40** rows (first 20 row numbers: 4, 36, 53, 111, 147, 151, 224, 256, 330, 371, 378, 449, 524, 537, 552, 588, 618, 650, 680, 811)

## Distinct Raw School Values
| Count | Raw School String |
| --- | --- |
| 953 | શ્રી રામ સર્વ વિદ્યાલય |
| 217 | શ્રી જાનકી કન્યા વિદ્યાલય |
| 3 | ડૉ. નટુભાઈ પી. પટેલ પોલિટેકનિક |
| 2 | ડૉ. એન. પી. પટેલ ITI |
| 1 | Janki kanya vidyalay |
| 1 | Sidosana Prathmik Sala, Jakasana Prathmik Sala |
| 1 | સાર્વજનિક વિધાલય  જાકાસણા |
| 1 | મંગલ સાધન હાઈસ્કૂલ મુદરડા |

## Candidate Same-Phone + Same-Name Row Numbers (Review Only — Never Auto-Merged)
1. Rows: 11, 13
2. Rows: 25, 26
3. Rows: 30, 36
4. Rows: 33, 35
5. Rows: 37, 39
6. Rows: 38, 469, 470, 768
7. Rows: 40, 45
8. Rows: 55, 58, 63
9. Rows: 67, 69
10. Rows: 72, 73
11. Rows: 75, 78
12. Rows: 87, 848
13. Rows: 88, 142
14. Rows: 90, 91
15. Rows: 96, 152
16. Rows: 105, 203
17. Rows: 110, 112
18. Rows: 114, 115, 116, 117
19. Rows: 128, 260
20. Rows: 129, 522
21. Rows: 136, 604
22. Rows: 151, 276
23. Rows: 153, 165
24. Rows: 155, 157
25. Rows: 178, 179, 180
26. Rows: 181, 182
27. Rows: 185, 188, 497
28. Rows: 198, 199, 202
29. Rows: 201, 884
30. Rows: 205, 206, 207
31. Rows: 212, 1396
32. Rows: 225, 950
33. Rows: 233, 681
34. Rows: 246, 1227
35. Rows: 264, 545
36. Rows: 266, 273
37. Rows: 267, 268
38. Rows: 278, 281
39. Rows: 289, 298
40. Rows: 294, 791
41. Rows: 304, 395
42. Rows: 313, 401, 402
43. Rows: 315, 523
44. Rows: 322, 323, 642
45. Rows: 328, 1306
46. Rows: 334, 815
47. Rows: 335, 339
48. Rows: 341, 825
49. Rows: 343, 346
50. Rows: 345, 840