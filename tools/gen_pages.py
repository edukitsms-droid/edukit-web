# Generates the small HTML shell of every app page from the list below. Each page's logic lives in public/assets/js/pages/<name>.js
import os
PAGES = {
 'dashboard':'Dashboard','security':'Security','students':'Students','student':'Student','families':'Families','classes':'Classes','subjects':'Subjects','staff':'Staff and users',
 'admissions':'Admissions','promotion':'Promotion','attendance':'Attendance','scores':'Scores','approvals':'Approvals','report-data':'Report data','results':'Results',
 'report-card':'Report cards','timetable':'Timetable','fees':'Fee setup','bills':'Bills','payments':'Payments','debtors':'Debtors','expenses':'Expenses','payroll':'Payroll',
 'stock':'Stock','finance-reports':'Finance reports','cbt':'CBT exams','cbt-edit':'CBT exam','cbt-results':'CBT results','cbt-student':'My CBT exams','cbt-take':'CBT exam',
 'announcements':'Announcements','calendar':'Calendar','messages':'Send emails','complaints':'Complaints','medical':'Medical','discipline':'Discipline','library':'Library',
 'documents':'Documents','settings':'School settings','audit':'Audit log','import':'Import EduKIT data','export':'Export data','trash':'Trash','owner':'Schools',
 'portal':'My portal','portal-results':'Report cards','portal-fees':'Fees and receipts','portal-attendance':'Attendance',
}
T='''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{t} · EduKIT</title><meta name="robots" content="noindex,nofollow"><link rel="stylesheet" href="assets/css/app.css"></head>
<body><div id="app"><p class="c mut" style="padding:40px">Loading…</p></div><noscript><p style="padding:20px">This site needs JavaScript.</p></noscript><script type="module" src="assets/js/pages/{n}.js"></script></body></html>
'''
root=os.path.join(os.path.dirname(__file__),'..','public')
for n,t in PAGES.items():
    open(os.path.join(root,n+'.html'),'w').write(T.format(n=n,t=t))
print(len(PAGES),'page shells written')
