"""Source of data/radio/phrases.json: one call per line of speech."""
import json, os
P=[]
def a(id,who,ch,ru,en,say=None,takes=1,prio=1,maxAge=20):
    d=dict(id=id,who=who,ch=ch,prio=prio,maxAge_s=maxAge,takes=takes,ru=ru,en=en)
    if say:d["say"]=say
    P.append(d)
N="пятьсот двадцать первый"
# stress that espeak-ng gets wrong, given as phonemes
ST={"Остановитесь":"ʌstʌnʌvʲˈitʲisʲ","уже":"uʒˈɛ","выруливайте":"vyrˈuɭʲivʌjtʲi","выруливаю":"vyrˈuɭʲivʌju","остановите":"ʌstʌnʌvʲˈitʲi","Измените":"ɪzmʲinʲˈitʲi","Уходите":"uxʌdʲˈitʲi","запустите":"zʌpusʲtʲˈitʲi","запросите":"zʌprʌsʲˈitʲi","Доложите":"dʌɭʌʒˈytʲi","бустерной":"bˈustʲirnʌj"}
import re
def s(t):
    t=t.replace("521-й",N).replace("07","ноль семь")
    for k,v in ST.items():t=re.sub(r"\b"+k+r"\b","[["+v+"]]",t)
    return t[0].upper()+t[1:]
def pil(id,ru,en,ch="radio",**k):a(id,"pilot",ch,ru,en,s(ru),**k)
def gc(id,ru,en,ch="radio",say=None,**k):a(id,"gc",ch,ru,en,s(say or ru),**k)
I="intercom"
# ground crew: plug-in line to the stand
pil("p.power.on","Янтарь, 521-й, прошу подключить аэродромное питание.","Yantar, 521, request ground power.",I,takes=2)
pil("p.power.off","Янтарь, 521-й, прошу отключить аэродромное питание.","Yantar, 521, request ground power off.",I,takes=2)
pil("p.chocks.out","Янтарь, 521-й, прошу убрать колодки.","Yantar, 521, request chocks out.",I,takes=2)
pil("p.chocks.in","Янтарь, 521-й, прошу установить колодки.","Yantar, 521, request chocks in.",I,takes=2)
gc("g.power.on.ack.1","Понял вас, 521-й. Питание подключаем, ждите.","Copy, 521. Connecting ground power, stand by.",I)
gc("g.power.on.ack.2","521-й, вас понял. Подключаем питание.","521, copy. Connecting ground power.",I)
gc("g.power.on.done","521-й, питание подключено, напряжение в норме.","521, ground power connected, voltage normal.",I)
gc("g.power.off.ack.1","Понял вас, 521-й. Питание отключаем.","Copy, 521. Disconnecting ground power.",I)
gc("g.power.off.ack.2","521-й, вас понял. Отключаем питание.","521, copy. Removing ground power.",I)
gc("g.power.off.done","521-й, питание отключено, кабель убран.","521, ground power disconnected, cable clear.",I)
gc("g.chocks.out.ack.1","Понял вас, 521-й. Убираем колодки, держите тормоза.","Copy, 521. Removing chocks, hold your brakes.",I)
gc("g.chocks.out.ack.2","521-й, вас понял. Колодки убираем, тормоза держать.","521, copy. Pulling the chocks, hold brakes.",I)
gc("g.chocks.out.done","521-й, колодки убраны, люди отошли.","521, chocks are out, personnel clear.",I)
gc("g.chocks.in.ack.1","Понял вас, 521-й. Устанавливаем колодки.","Copy, 521. Setting the chocks.",I)
gc("g.chocks.in.ack.2","521-й, вас понял. Ставим колодки.","521, copy. Chocks going in.",I)
gc("g.chocks.in.done","521-й, колодки установлены.","521, chocks are in.",I)
gc("g.no.already","521-й, уже выполнено.","521, that is already done.",I)
gc("g.no.rpm","521-й, не могу. Уберите обороты на малый газ.","521, unable. Reduce to idle first.",I)
gc("g.no.moving","521-й, не могу. Сначала остановите самолёт.","521, unable. Stop the aircraft first.",I)
gc("g.no.busy","521-й, подождите, ещё работаем.","521, wait, we are still working.",I)
gc("g.stopped","521-й, стойте! Самолёт движется, работу прекратили.","521, stop! The aircraft is moving, work abandoned.",I,prio=2,maxAge=6)
gc("g.torn","521-й, кабель питания оборван! Остановитесь!","521, the power cable has been torn off! Stop!",I,prio=2,maxAge=6)
# tower
pil("p.check","Янтарь, я 521-й. Как слышите меня?","Yantar, this is 521. How do you read?",takes=2)
gc("g.check.1","521-й, я Янтарь. Слышу вас отлично.","521, Yantar. Reading you loud and clear.")
gc("g.check.2","521-й, Янтарь на связи. Слышу вас хорошо.","521, Yantar here. Reading you well.")
pil("p.again","Янтарь, 521-й, повторите.","Yantar, 521, say again.")
gc("g.again.none","521-й, для вас ничего не передавал.","521, nothing was sent to you.")
pil("p.start","Янтарь, 521-й, к запуску готов. Прошу запуск.","Yantar, 521, ready to start. Request engine start.",takes=2)
gc("g.start.1","521-й, запуск разрешаю.","521, cleared to start.")
gc("g.start.2","521-й, вас понял. Запуск двигателей разрешаю.","521, copy. Cleared to start engines.")
gc("g.start.running","521-й, двигатели уже запущены. Запрашивайте руление.","521, your engines are already running. Request taxi.")
pil("p.start.rb","Понял, запускаю.","Copy, starting.")
pil("p.taxi","Янтарь, 521-й, двигатели запущены. Прошу руление.","Yantar, 521, engines running. Request taxi.",takes=2)
gc("g.taxi.1","521-й, руление разрешаю. Полоса 07.","521, cleared to taxi. Runway 07.")
gc("g.taxi.2","521-й, выруливайте. Полоса 07. Внимание на рулёжке.","521, taxi out. Runway 07. Watch your taxiway.")
gc("g.taxi.engines","521-й, руление запрещаю. Сначала запустите оба двигателя.","521, taxi denied. Start both engines first.")
gc("g.taxi.chocks","521-й, руление запрещаю. Колодки не убраны.","521, taxi denied. Chocks are still in.")
pil("p.taxi.rb","Понял, выруливаю.","Copy, taxiing.")
pil("p.takeoff","Янтарь, 521-й, к взлёту готов. Прошу взлёт.","Yantar, 521, ready for take-off. Request take-off.",takes=2)
W={"clear":("ветер тихий","wind calm"),
"scattered":("ветер встречно-боковой, четыре метра","quartering headwind, 4 metres per second"),
"overcast":("ветер встречно-боковой, пять метров. Облачность низкая","quartering headwind, 5 metres per second. Low cloud"),
"rain":("ветер встречно-боковой, восемь метров. Полоса мокрая","quartering headwind, 8 metres per second. Runway wet"),
"storm":("внимание, гроза. Ветер четырнадцать метров, порывы до двадцати","caution, storm. Wind 14 metres per second, gusting 20")}
for k,(r,e) in W.items():
    dig=r
    for x,y in(("четырнадцать","14"),("двадцати","20"),("четыре","4"),("пять","5"),("восемь","8")):dig=dig.replace(x,y)
    gc("g.takeoff."+k,f"521-й, {dig}. Взлёт разрешаю.",f"521, {e}. Cleared for take-off.",say=f"521-й, {r}. Взлёт разрешаю.")
    gc("g.land."+k,f"521-й, {dig}. Посадку разрешаю, полоса 07.",f"521, {e}. Cleared to land, runway 07.",say=f"521-й, {r}. Посадку разрешаю, полоса 07.")
gc("g.takeoff.runway","521-й, взлёт запрещаю. Сначала займите полосу.","521, take-off denied. Line up on the runway first.")
gc("g.takeoff.engines","521-й, взлёт запрещаю. Двигатели не запущены.","521, take-off denied. Your engines are not running.")
pil("p.takeoff.rb","Понял, взлетаю.","Copy, taking off.")
pil("p.land","Янтарь, 521-й, прошу посадку.","Yantar, 521, request landing.",takes=2)
pil("p.land.gear","Янтарь, 521-й, шасси выпущено. Прошу посадку.","Yantar, 521, gear down. Request landing.",takes=2)
gc("g.land.far","521-й, следуйте на аэродром. Посадку запросите на удалении двадцать километров.".replace("двадцать","20"),"521, proceed to the airfield. Request landing at 20 kilometres.",say="521-й, следуйте на аэродром. Посадку запросите на удалении двадцать километров.")
pil("p.land.rb","Посадку разрешили, понял.","Cleared to land, copy.")
# unasked
gc("g.airborne","521-й, взлёт нормальный. Работу разрешаю.","521, good take-off. Cleared to operate.",maxAge=15)
gc("g.noclear.takeoff","521-й, взлёт без разрешения! Доложите обстановку.","521, you took off without clearance! Report your situation.",prio=2,maxAge=15)
gc("g.noclear.land","521-й, посадка без разрешения. Немедленно освободите полосу!","521, you landed without clearance. Vacate the runway immediately!",maxAge=20)
gc("g.landed","521-й, посадка нормальная. Освобождайте полосу, заруливайте на стоянку.","521, good landing. Vacate the runway and taxi to the stand.",maxAge=30)
gc("g.home","521-й, с возвращением. Конец связи.","521, welcome back. Out.",maxAge=30)
gc("g.gear","521-й, шасси! Проверьте шасси!","521, gear! Check your gear!",prio=2,maxAge=4)
gc("g.goaround","521-й, шасси не выпущено! Уходите на второй круг!","521, gear is not down! Go around!",prio=2,maxAge=3)
pil("p.goaround.rb","Понял, ухожу на второй круг.","Copy, going around.",prio=2,maxAge=5)
gc("g.crash","521-й, я Янтарь, ответьте. 521-й, ответьте!","521, this is Yantar, respond. 521, respond!",prio=2,maxAge=15)
Z={"POL":("Польши","Polish"),"SWE":("Швеции","Swedish"),"DNK":("Дании","Danish"),"FRG":("ФРГ","West German")}
for k,(r,e) in Z.items():
    sr=r.replace("ФРГ","Федеративной Германии")
    gc("g.border.near."+k,f"521-й, внимание! Подходите к границе {r}. Измените курс.",f"521, caution! You are approaching {e} airspace. Change course.",say=f"521-й, внимание! Подходите к границе {sr}. Измените курс.",prio=2,maxAge=10)
    gc("g.border.in."+k,f"521-й, вы нарушили границу {r}! Немедленно возвращайтесь!",f"521, you have violated {e} airspace! Return immediately!",say=f"521-й, вы нарушили границу {sr}! Немедленно возвращайтесь!",prio=2,maxAge=15)
pil("p.border.rb","Вас понял, отворачиваю.","Copy, turning away.",prio=2,maxAge=8)
gc("g.border.out","521-й, вы покинули чужое воздушное пространство. Продолжайте полёт.","521, you have left foreign airspace. Continue your flight.",maxAge=15)
# cockpit voice warnings: the texts of the cockpit data, so that the unit says what it shows
C=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","..","data","aircraft","mig29a-cockpit.json"),encoding="utf-8"))
for x,t in [(q["id"],q["voice"]) for q in C["warnings"] if "voice" in q]+[(k,C["voice"][k]) for k in("seeAekran","test")]:
    a("w."+x,"warning","cockpit",t["ru"],t["en"],t["ru"].replace("ЭКРАН","экран")+".",prio=3,maxAge=4)
d={"about":"M5 radio. One entry = one line: Russian text, English text, what is spoken (say) and its clips. Draft wording, ESTIMATED: not checked by a Russian speaker. Yantar and 521 are fictional call signs. Clips are made by tools/radio/build_voice.py.",
"speakers":{"pilot":{"ru":"Лётчик","en":"Pilot"},"gc":{"ru":"Янтарь","en":"Ground control"},"warning":{"ru":"Речевой информатор","en":"Voice warning"}},"phrases":P}
json.dump(d,open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","..","data","radio","phrases.json"),"w",encoding="utf-8"),ensure_ascii=False,indent=1)
print(len(P),sum(p["takes"] for p in P))
