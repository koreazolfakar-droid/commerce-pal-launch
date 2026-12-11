# تعليمات Claude لهذا المستودع

اقرأ أيضاً `AGENTS.md`، فالمشروع مربوط بـ Lovable.

## قواعد إلزامية

1. **العمل على هذا المستودع حصراً** (`koreazolfakar-droid/commerce-pal-launch`).
2. **عدم إنشاء مشروع جديد.** كل التعديلات تتم داخل هذا المشروع القائم.
3. **عدم حذف أي ميزة موجودة.** أي تعديل يجب أن يحافظ على كل الوظائف الحالية.
4. **إنشاء Branch مستقل لإعداد Agents و Skills** (مثلاً `claude/agents-skills-setup`)، وعدم العمل مباشرة على `main`.
5. **اختبار كل شيء قبل فتح PR:** lint، type-check، الاختبارات (unit و e2e عبر Playwright)، والـ build.
6. **عدم النشر على Production دون موافقة صريحة من صاحب المشروع**، سواء على Cloudflare أو Vercel أو Supabase أو أي منصة أخرى.

## ملاحظات Git

- لا force push، ولا rebase أو amend أو squash لـ commits منشورة (بسبب ربط Lovable).
- أي commit يُدفع لفرع مربوط بـ Lovable يجب أن يترك الفرع في حالة عاملة.
