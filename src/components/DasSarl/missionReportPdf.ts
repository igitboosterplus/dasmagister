import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import type { Database } from '@/integrations/supabase/types'

type Mission = Database['public']['Tables']['missions']['Row']

export async function missionReportPdf(m:Mission, text:string, attachment?:File) {
  const doc=await PDFDocument.create()
  const normal=await doc.embedFont(StandardFonts.Helvetica)
  const bold=await doc.embedFont(StandardFonts.HelveticaBold)
  const ink=rgb(.06,.18,.32)
  const green=rgb(.08,.38,.29)
  doc.setTitle('Rapport de mission • '+m.title)
  function newPage(){
    const page=doc.addPage([595,842])
    page.drawText('SYGOPIA     /     RAPPORT DE MISSION',{x:45,y:785,size:14,font:bold,color:ink})
    page.drawLine({start:{x:45,y:770},end:{x:550,y:770},color:green})
    page.drawText('Document confidentiel     •     Page '+doc.getPageCount(),{x:45,y:32,size:9,font:normal,color:ink})
    return page
  }
  let page=newPage(), y=743
  function line(value:string,heading=false){
    const font=heading?bold:normal
    // Wrap long identifiers as well as normal French prose.
    const print=(s:string)=>{
      if(y<58){page=newPage();y=743}
      page.drawText(s,{x:45,y,size:11,font,color:heading?green:ink})
      y-=16
    }
    for(const paragraph of value.normalize('NFC').replace(/\t/g,'    ').split(/\r?\n/)){
      let buffer='',width=0
      for(const char of paragraph){
        const w=font.widthOfTextAtSize(char,11)
        if(width+w>500){
          const split=buffer.lastIndexOf(' ')
          print(split>0?buffer.slice(0,split):buffer)
          buffer=split>0?buffer.slice(split+1):''
          width=font.widthOfTextAtSize(buffer,11)
        }
        buffer+=char
        width+=w
      }
      print(buffer)
    }
  }
  const stamp=(s:string)=>new Date(s).toLocaleString('fr-FR',{timeZone:'Africa/Douala'})
  line(m.title,true)
  if(m.location)line(m.location)
  if(m.started_at)line('Début : '+stamp(m.started_at))
  if(m.completed_at)line('Fin : '+stamp(m.completed_at))
  if(attachment){
    await doc.attach(await attachment.arrayBuffer(),attachment.name,{mimeType:attachment.type})
    line('Fichier joint au PDF : '+attachment.name,true)
  }
  y-=12
  line('Compte rendu',true)
  line(text)
  return new File([new Uint8Array(await doc.save())],'rapport.pdf',{type:'application/pdf'})
}
