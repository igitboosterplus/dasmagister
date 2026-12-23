import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'

type Row = (string | number)[]
type Report = {summary:Row[], details:Row[], submissions:{id:string,date:string,title:string}[]}
const ink='#182f48', teal='#146453', red='#953d28', muted='#45596c'
const date=(s:string)=>s.split('-').reverse().join('/')
const pad=(n:number)=>String(n).padStart(2,'0')
const duration=(n:number)=>Math.floor(n/60)+' h '+pad(n%60)+' min'
const rate=(n:number,d:number)=>d?(100*n/d).toFixed(1).replace('.',',')+' %':'—'

export function renderAttendance(data:Report,start:string,end:string,today:string,
  organization:string,personal:boolean,logo?:Uint8Array) {
  const pdf=new jsPDF({format:'a4',compress:true})
  pdf.setProperties({title:'État de présence et de mission • '+organization,author:'SYGOPIA'})
  function text(s:string,x:number,y:number,size=10,color=ink,bold=false,right=false,serif=false) {
    pdf.setFont(serif?'times':'helvetica',bold?'bold':'normal').setFontSize(size).setTextColor(color)
    pdf.text(s,x,y,{align:right?'right':'left'})
  }
  function rule(y:number,color='#c4ced6') {pdf.setDrawColor(color).setLineWidth(.25).line(15,y,195,y)}
  function short(s:string,width:number,size=10){
    pdf.setFont('helvetica','bold').setFontSize(size)
    if(pdf.getTextWidth(s)<=width)return s
    return pdf.splitTextToSize(s,width-5)[0]+'…'
  }
  const headings:string[]=[]
  const people=data.summary.map((r,i)=>{
    const rows=data.details.filter(d=>d[8]===r[10])
    const work=rows.filter(d=>d[9] && d[2]!=='Journée en cours' && d[2]!=='En attente de validation')
    const attended=work.filter(d=>String(d[2]).startsWith('Présent')||d[2]==='Mission').length
    const missing=rows.filter(d=>d[2]==='Absence estimée')
    const excused=rows.filter(d=>d[2]==='Absence approuvée')
    const late=rows.filter(d=>d[2]==='Présent en retard')
    const missions=rows.filter(d=>d[6])
    const reports=data.submissions.filter(s=>s.id===r[10])
    const sick=excused.filter(d=>d[7]==='Maladie').length
    const name=pad(i+1)+'   '+r[0]
    const days=work.length, minutes=Number(r[3]), present=Number(r[1])
    const regularity=rate(Number(r[7])-late.length-missing.length,Number(r[7]))
    const attendance=rate(attended,days)
    const summary=[
      'Jours prévus au planning : '+days+'     /     Présences sur ces jours : '+attended+'     /     Taux de présence : '+attendance,
      'Absences : '+(missing.length+excused.length)+' au total, dont '+excused.length+ ' avec justificatif et '+missing.length+' à justifier.',
      'Retards : '+late.length+' sur '+present+' jours pointés ('+duration(minutes)+'). Jours en mission : '+missions.length+'.'
    ]
    return {rows,missing,excused,late,missions,reports,sick,name,days,minutes,present,regularity,attendance,summary,attended,unknown:r[9]}
  })
  if(!personal){
    const sum=(fn:(p:typeof people[number])=>number)=>people.reduce((n,p)=>n+fn(p),0)
    const planned=sum(p=>p.days), covered=sum(p=>p.attended)
    const delays=sum(p=>p.late.length), missing=sum(p=>p.missing.length)
    const approved=sum(p=>p.excused.length), minutes=sum(p=>p.minutes)
    text('BILAN DE LA PÉRIODE',15,50,10,teal,true)
    const lines=[
      'Effectif étudié : '+people.length+'     /     Présence : '+covered+' journées sur '+planned+' prévues ('+rate(covered,planned)+').',
      'Absences : '+(approved+missing)+' journées, dont '+approved+' approuvées et '+missing+' à vérifier.',
      'Retards : '+delays+' pour une durée cumulée de '+duration(minutes)+'. Jours en mission : '+sum(p=>p.missions.length)+'.',
      'Salariés avec au moins une absence à vérifier : '+people.filter(p=>p.missing.length).length+'.'
    ]
    lines.forEach((line,i)=>text(line,15,59+i*6,10,i===3&&missing?red:ink))
    text('TABLEAU DU PERSONNEL',15,90,10,teal,true)
    const counts=[planned,covered,approved,missing,delays,duration(minutes),sum(p=>p.missions.length),rate(covered,planned)]
    autoTable(pdf,{startY:95,margin:{top:46,bottom:30,left:15,right:15},
      head:[['Personnel','Prévus','Présents','Abs. appr.','À vérifier','Retards','Cumul','Mission','Présence']],
      body:people.map(p=>[p.name,p.days,p.attended,p.excused.length,p.missing.length,p.late.length,duration(p.minutes),p.missions.length,p.attendance]),
      foot:[['Ensemble',...counts]],showFoot:'lastPage',
      styles:{fontSize:8,cellPadding:1.6,textColor:ink},columnStyles:{0:{cellWidth:40},6:{cellWidth:24}},
      headStyles:{fillColor:ink,textColor:'#ffffff'},footStyles:{fillColor:teal,textColor:'#ffffff'}})
    for(let page=1;page<=pdf.getNumberOfPages();page++){
      pdf.setPage(page)
      headings.push('Rapport général du personnel')
      text('Les volumes sont exprimés en journées par salarié. Les missions peuvent coïncider avec une présence.',15,274,8.5,muted)
    }
  }
  if(!personal) people.forEach((p,i)=>{
    if(i%4===0){
      pdf.addPage()
      headings.push('État récapitulatif du personnel')
      text('ASSIDUITÉ ET PONCTUALITÉ',15,47,9,teal,true)
      text('Fiches individuelles en annexe',195,47,9,muted,false,true)
    }
    const y=55+(i%4)*53
    rule(y,ink)
    text(short(p.name,115,12),15,y+8,12,ink,true)
    text('Régularité   '+p.regularity,195,y+8,10,teal,true,true)
    p.summary.forEach((line,j)=>text(line,15,y+17+j*6,10))
    const check=[p.missing.length?'Absences à vérifier : '+p.missing.map(d=>date(String(d[1])).slice(0,5)).join(', '):'',
      p.unknown?'Jours sans horaire : '+p.unknown:'',p.missions.length?'Contrôler les retours et les rapports de mission.':''].filter(Boolean)
    text(short(check.join('   /   ')||'Aucune absence en attente de justification.',178,9),15,y+39,9,check.length?red:teal,true)
    if(i%4===3||i===people.length-1){
      rule(267)
      text('La régularité tient compte des retards et des absences estimées. Les absences approuvées sont exclues du calcul.',15,274,8.5,muted)
    }
  })
  for(const p of people){
    if(headings.length)pdf.addPage()
    const first=pdf.getNumberOfPages()
    let y=48
    const next=()=>{pdf.addPage();y=48}
    function section(title:string,space=26){
      if(y+space>279)next()
      text(title,15,y,11,teal,true)
      rule(y+2)
      y+=7
    }
    function paragraph(s:string,color=ink){
      pdf.setFont('helvetica','normal').setFontSize(10)
      for(const line of pdf.splitTextToSize(s,178)){
        if(y>276)next()
        text(line,15,y,10,color)
        y+=4.6
      }
      y+=1.6
    }
    function table(head:string[],body:Row[],widths:number[]){
      autoTable(pdf,{startY:y-2,head:[head],body,margin:{left:15,right:15,top:45,bottom:21},
        styles:{fontSize:8.8,cellPadding:0.9,textColor:ink,valign:'middle'},
        headStyles:{fillColor:ink,textColor:'#ffffff'},alternateRowStyles:{fillColor:'#f0f4f6'},
        columnStyles:Object.fromEntries(widths.map((cellWidth,i)=>[i,{cellWidth}])),rowPageBreak:'avoid'})
      y=(pdf as jsPDF & {lastAutoTable:{finalY:number}}).lastAutoTable.finalY+7
    }
    section('I.   Bilan de présence et de ponctualité')
    paragraph('Sur '+p.days+' jours prévus au planning, '+p.attended+' ont été couverts, missions comprises. Le taux de présence est de '+p.attendance+'. La régularité s’établit à '+p.regularity+'.')
    paragraph('Absences relevées : '+(p.excused.length+p.missing.length)+' au total, dont '+p.excused.length+' avec autorisation'+(p.sick?' ('+p.sick+' pour maladie)':'')+' et '+p.missing.length+' sans justificatif approuvé. ')
    paragraph('Sur '+p.present+' jours pointés, '+p.late.length+ ' avec retard, soit '+rate(p.late.length,p.present)+' des jours pointés. Durée cumulée : '+duration(p.minutes)+'.'+(p.late.length?' '+(p.late.every(d=>d[11]==='Aucun justificatif')?'Aucun des retards n’a été justifié.':'Justificatifs des retards à vérifier.'):''))
    if(p.unknown)paragraph('Planning inconnu pour '+p.unknown+' jour(s). Ces dates ne permettent pas de conclure à une absence.',red)
    section('II.   Absences et retards',38)
    const incidents=p.rows.filter(d=>p.excused.includes(d)||p.missing.includes(d)||p.late.includes(d))
    if(incidents.length)table(['Date','Constat','Durée','Justification'],incidents.map(d=>[
      date(String(d[1])),p.late.includes(d)?'Retard à l’arrivée':'Absence',
      p.late.includes(d)?duration(Number(d[5])):'1 jour',
      p.late.includes(d)?d[11]||'À vérifier':d[7]||'Aucune approbation enregistrée'
    ]),[30,46,32,72])
    else paragraph('Aucune absence ni aucun retard relevé.')
    section('III.   Missions et pièces de suivi',40)
    if(p.missions.length){
      paragraph('Jours en mission : '+p.missions.length+'. Les retours déclarés sont renseignés par le salarié.')
      table(['Date','Lieu, objet et horaires','Retour','Rapport'],p.missions.map(d=>[
        date(String(d[1])),d[10]||d[6],d[12]||'À vérifier',d[13]||'À vérifier'
      ]),[28,84,32,36])
      if(p.missions.some(d=>!d[12]||!d[13]))paragraph('La clôture d’une mission ne confirme pas le retour sur site. Les dépôts ci-dessous ne sont pas automatiquement rattachés aux missions.',muted)
    }else paragraph('Aucune mission enregistrée.')
    if(p.reports.length){
      if(y>248)next()
      table(['Dépôt','Rapports soumis pendant la période'],p.reports.map(s=>[date(s.date),s.title]),[32,148])
    }
    const outstanding=p.missions.filter(d=>String(d[12]).includes('Non confirmé')||String(d[13]).includes('Non remis'))
    if(outstanding.length)paragraph('Suivi requis : '+outstanding.map(d=>date(String(d[1]))+' • '+d[10]).join(' ; '),red)
    section('IV.   Observations et visas',31)
    rule(y+3);rule(y+11)
    text('Signature du salarié',15,y+18,9,ink,true)
    text('Visa du responsable',195,y+18,9,ink,true,true)
    next()
    section('Annexe   /   Relevé journalier')
    table(['Date','Situation','Entrée','Sortie','Retard','Mission ou motif'],p.rows.map(d=>[
      date(String(d[1])),d[2],d[3],d[4],d[5]?d[5]+' min':'',d[6]||d[7]
    ]),[25,43,20,20,21,51])
    if(y>257)next()
    paragraph('Régularité = jours pointés à l’heure et missions sans pointage, divisés par les jours pointés, les missions sans pointage et les absences estimées. Le planning actuel sert de référence. Les dates sans horaire et les journées en cours sans pointage ne génèrent aucune absence.',muted)
    for(let n=first;n<=pdf.getNumberOfPages();n++)headings.push(p.name)
  }
  headings.forEach((title,i)=>{
    pdf.setPage(i+1)
    if(logo)pdf.addImage(logo,'PNG',15,11,16,16,'logo')
    text(short(organization,102,9),36,15,9,teal,true)
    text('Rapport de présence et de mission',36,24,16,ink,true,false,true)
    text('PÉRIODE EXAMINÉE',195,15,8,muted,true,true)
    text(date(start)+' – '+date(end),195,23,9,ink,true,true)
    rule(30,ink)
    text(short(title,175,12),15,38,12,ink,true)
    rule(282)
    text('SYGOPIA   /   CONFIDENTIEL',15,288,8,muted,true)
    text('Édité le '+date(today)+'   •   Heure de Douala',80,288,8,muted)
    text('Page '+(i+1)+' / '+headings.length,195,288,8,ink,true,true)
  })
  return pdf
}
