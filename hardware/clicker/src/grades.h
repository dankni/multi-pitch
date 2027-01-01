// Generated from website/training/common/grade-conversions.js by npm run generate-clicker-grades: don't edit
#pragma once

struct System { const char* name; const char* grades; };

const System BOULDER_SYSTEMS[] = {
  { "Hueco",
    "VB V0 V1 V2 V3 V4 V5 V6 V7 V8 V9 V10 V11 V12 V13 V14 V15 V16 V17" },
  { "British",
    "3c=VB 4a=V0 4b=V1 4c=V2 5a=V3 5b=V4 5c=V5 6a=V6 6b=V7 6c=V9 7a=V10 7b=V12 7c=V15" },
  { "Font",
    "f3 f4 f4+ f5 f5+ f6A f6A+ f6B f6B+ f6C f6C+ f7A f7A+ f7B f7B+ f7C f7C+ f8A f8A+ f8B f8B+ f8C f8C+ f9A" },
};
const System SPORT_SYSTEMS[] = {
  { "French",
    "4a 4b 4c 5a 5b 5c 6a 6a+ 6b 6b+ 6c 6c+ 7a 7a+ 7b 7b+ 7c 7c+ 8a 8a+ 8b 8b+ 8c 8c+ 9a 9a+ 9b 9b+ 9c" },
  { "YDS",
    "5.5=4a 5.6=4b 5.7=4c 5.8=5b 5.9=5c 5.10a=6a 5.10b=6a 5.10c=6a+ 5.10d=6b 5.11a=6b+ 5.11b=6c 5.11c=6c+ 5.11d=7a "
    "5.12a=7a+ 5.12b=7b 5.12c=7b+ 5.12d=7c 5.13a=7c+ 5.13b=8a 5.13c=8a+ 5.13d=8b 5.14a=8b+ 5.14b=8c 5.14c=8c+ "
    "5.14d=9a 5.15a=9a+ 5.15b=9b 5.15c=9b+ 5.15d=9c" },
  { "Ewbank",
    "12=4a 13=4b 14=4c 15=5a 16=5b 17=5c 18=6a 19=6a+ 20=6b 21=6b+ 22=6c 23=7a 24=7a+ 25=7b 26=7b+ 27=7c 28=7c+ "
    "29=8a 30=8a+ 31=8b 32=8b+ 33=8c 34=8c+ 35=9a 36=9a+ 37=9b 38=9b+ 39=9c" },
};
const System TRAD_SYSTEMS[] = {
  { "British",
    "M D VD HVD S HS VS HVS E1 E2 E3 E4 E5 E6 E7 E8 E9 E10 E11" },
  { "UIAA",
    "I=M II=D III=VD III+=HVD IV-=HVD IV=S IV+=HS V=VS V+=HVS VI-=HVS VI=E1 VI+=E2 VII-=E2 VII=E3 VII+=E3 VIII-=E4 "
    "VIII=E5 VIII+=E6 IX-=E6 IX=E7 IX+=E7 X-=E8 X=E8 X+=E9 XI-=E9 XI=E10 XI+=E11 XII-=E11" },
  { "Norwegian",
    "2=M 3=D 4=VD 4+=S 5-=HS 5=VS 5+=HVS 6-=E1 6=E2 6+=E3 7-=E3 7=E4 7+=E5 8-=E5 8=E6 8+=E7 9-=E7 9=E8 9+=E9 10-=E9 "
    "10=E10 10+=E11" },
  { "YDS",
    "5.2=M 5.3=D 5.4=VD 5.5=S 5.6=HS 5.7=VS 5.8=VS 5.9=HVS 5.10a=E1 5.10b=E1 5.10c=E2 5.10d=E2 5.11a=E3 5.11b=E3 "
    "5.11c=E4 5.11d=E4 5.12a=E5 5.12b=E5 5.12c=E6 5.12d=E6 5.13a=E7 5.13b=E7 5.13c=E8 5.13d=E8 5.14a=E9 5.14b=E9 "
    "5.14c=E10 5.14d=E10 5.15a=E11 5.15b=E11" },
  { "Ewbank",
    "7=M 8=D 10=VD 11=S 12=S 13=HS 14=VS 15=VS 16=VS 17=HVS 18=E1 19=E1 20=E2 21=E2 22=E3 23=E4 24=E5 25=E5 26=E6 "
    "27=E6 28=E7 29=E7 30=E8 31=E8 32=E9 33=E9 34=E10 35=E10 36=E11 37=E11" },
  { "Saxon",
    "II=M III=D IV=VD V=S VI=HS VIIa=VS VIIb=HVS VIIc=E1 VIIIa=E1 VIIIb=E2 VIIIc=E3 IXa=E3 IXb=E4 IXc=E5 Xa=E5 "
    "Xb=E6 Xc=E7 XIa=E7 XIb=E8 XIc=E9 XIIa=E9 XIIb=E10 XIIc=E10 XIIIa=E11" },
  { "French",
    "2=M 3a=D 3b=D 3c=VD 4a=S 4b=HS 4c=VS 5a=VS 5b=HVS 5c=HVS 6a=E1 6a+=E1 6b=E2 6b+=E3 6c=E3 6c+=E4 7a=E4 7a+=E5 "
    "7b=E5 7b+=E6 7c=E6 7c+=E7 8a=E7 8a+=E8 8b=E8 8b+=E9 8c=E9 8c+=E10 9a=E10 9a+=E11 9b=E11" },
  { "Brazilian",
    "II=M IIsup=D III=VD IIIsup=S IV=HS IVsup=VS V=HVS Vsup=E1 VI=E2 VIsup=E2 7a=E3 7b=E3 7c=E4 8a=E5 8b=E5 8c=E6 "
    "9a=E6 9b=E7 9c=E7 10a=E8 10b=E8 10c=E9 11a=E9 11b=E10 11c=E10 12a=E11 12b=E11" },
};
