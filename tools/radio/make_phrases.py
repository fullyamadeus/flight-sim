"""Source of data/radio/phrases.json: one call per line of speech."""
import json, os
P=[]
def a(id,who,ch,ru,en,say=None,takes=1,prio=1,maxAge=20):
    d=dict(id=id,who=who,ch=ch,prio=prio,maxAge_s=maxAge,takes=takes,ru=ru,en=en)
    if say:d["say"]=say
    P.append(d)
N="пятьсот двадцать первый"
# stress that espeak-ng gets wrong, given as phonemes
ST={"Остановитесь":"ʌstʌnʌvʲˈitʲisʲ","уже":"uʒˈɛ","выруливайте":"vyrˈuɭʲivʌjtʲi","выруливаю":"vyrˈuɭʲivʌju","остановите":"ʌstʌnʌvʲˈitʲi","Измените":"ɪzmʲinʲˈitʲi","Уходите":"uxʌdʲˈitʲi","уходите":"uxʌdʲˈitʲi","запустите":"zʌpusʲtʲˈitʲi","запросите":"zʌprʌsʲˈitʲi","Доложите":"dʌɭʌʒˈytʲi","бустерной":"bˈustʲirnʌj"}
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
# talk-down by landing radar (M6.1); the numbers come from data/radio/talkdown.json
T=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","..","data","radio","talkdown.json"),encoding="utf-8"))
ONES="ноль один два три четыре пять шесть семь восемь девять десять одиннадцать двенадцать тринадцать четырнадцать пятнадцать шестнадцать семнадцать восемнадцать девятнадцать".split()
TENS="- - двадцать тридцать сорок пятьдесят шестьдесят семьдесят восемьдесят девяносто".split()
HUND="- сто двести триста четыреста пятьсот шестьсот".split()
def num(n):
    if n>=1000:return ("" if n<2000 else "три ")+("тысяча" if n<2000 else "тысячи")+(" "+num(n%1000) if n%1000 else "")
    w=[HUND[n//100]] if n>=100 else [];n%=100
    if n>=20:w.append(TENS[n//10]);n%=10
    if n or not w:w.append(ONES[n])
    return " ".join(w)
def live(id,ru,en,n=None,**k):
    # the comma keeps word and number apart; without it "правее сто" runs together
    gc(id,ru,en,say=ru if n is None else ru.replace(" "+str(n),", "+num(n)),maxAge=2,**k);P[-1]["live"]=True
pil("p.par","Янтарь, 521-й, прошу заход по радиолокатору.","Yantar, 521, request talk-down.")
gc("g.par.ack","521-й, Янтарь. Наблюдаю вас. Выполняйте мои команды.","521, Yantar. I have you on radar. Follow my commands.")
pil("p.par.rb","Понял, выполняю.","Copy, will comply.")
gc("g.par.far","521-й, вас не наблюдаю. Подойдите ближе к аэродрому.","521, I do not have you on radar. Come closer to the airfield.")
pil("p.par.off","Янтарь, 521-й, дальше захожу самостоятельно.","Yantar, 521, continuing on my own.")
gc("g.par.off","Понял вас, 521-й. Выполняйте самостоятельно.","Copy, 521. Continue on your own.")
gc("g.par.config","521-й, выпустить шасси и закрылки. Скорость 330.","521, gear and flaps down. Speed 330.",say="521-й, выпустить шасси и закрылки. Скорость триста тридцать.")
gc("g.par.descend","521-й, входите в глиссаду. Снижение четыре метра в секунду.","521, entering the glide path. Descend at 4 metres per second.",maxAge=8)
gc("g.par.end","Полоса перед вами. Садитесь по огням.","The runway is ahead of you. Land by the lights.",maxAge=4)
gc("g.par.again","521-й, заход не получился. Повторим, выполняйте мои команды.","521, that approach did not work. We will repeat it, follow my commands.",prio=2,maxAge=8)
gc("g.par.around","521-й, уходите на второй круг! Повторим заход.","521, go around! We will repeat the approach.",prio=2,maxAge=4)
gc("g.par.low","521-й, опасно низко! Прекратите снижение!","521, dangerously low! Stop your descent!",prio=2,maxAge=3)
live("g.par.call","521-й.","521.")
for h in(T["lead"]["height_m"],T["lead"]["far_height_m"]):live(f"g.par.alt.{h}",f"Высота {h}.",f"Altitude {h}.",h)
f=T["say"]["fineHeadings_deg"]
for h in sorted(set(range(10,361,10))|set(range(f["from"],f["to"]+1,f["step"]))):live(f"g.par.h.{h:03d}",f"Курс {h}.",f"Heading {h:03d}.",h)
for k in T["say"]["distance_km"]:live(f"g.par.km.{k}",f"Удаление {k}.",f"Distance {k}.",k)
live("g.par.course","На курсе.","On course.")
for d in T["say"]["aside_m"]:
    live(f"g.par.left.{d}",f"Левее {d}.",f"{d} left of course.",d)
    live(f"g.par.right.{d}",f"Правее {d}.",f"{d} right of course.",d)
live("g.par.glide","На глиссаде.","On glide path.")
for d in T["say"]["glide_m"]:
    live(f"g.par.above.{d}",f"Выше {d}.",f"{d} above glide path.",d)
    live(f"g.par.below.{d}",f"Ниже {d}.",f"{d} below glide path.",d)
# command post (M6.2): takes over after take-off, then only speaks if its cues are ignored. "Granit" is fictional
def cmd(id,ru,en,**k):a(id,"command","radio",ru,en,s(ru),**k)
cmd("c.takeover","521-й, я Гранит. Управление принял. Следуйте по командам наведения. Соблюдайте радиомолчание.","521, this is Granit. I have control. Follow the guidance cues. Keep radio silence.",maxAge=30)
cmd("c.heading","521-й, курс! Выполняйте команду наведения.","521, heading! Follow the guidance.",maxAge=10)
cmd("c.altitude","521-й, высота! Выполняйте команду наведения.","521, altitude! Follow the guidance.",maxAge=10)
cmd("c.speed","521-й, скорость! Выполняйте команду наведения.","521, speed! Follow the guidance.",maxAge=10)
cmd("c.gone","521-й, цель покинула наше воздушное пространство. Перехват прекратить, возвращайтесь на аэродром.","521, the target has left our airspace. Break off the intercept, return to the airfield.",prio=2,maxAge=30)
# the mission (M6.4): the script is in docs/PLAN.md.
first=len(P)
# sounds that espeak-ng gets wrong in these lines: a stray quote mark, a hard l, "nat" for "nad", a weak last l. The comma keeps "я" and "Янтарь" apart. Kept apart from ST, so that recorded lines keep their text
ST_MISSION={r"Цель(?= подходит)":"tsˈɛɭʲɭʲ",r"цели(?= без)":"tsˈɛːɭʲi",r"я Янтарь\.":"ja, jantˈɑrʲ.","выполнил":"vˈypʌɭnʲiɭɭ","включить":"fkɭʲutʃʲˈitʲ","выключить":"vˈykɭʲutʃʲitʲ","цель":"tsˈɛɭʲ","Цель":"tsˈɛɭʲ","двигатель":"dvʲˈiɡʌtʲiɭʲ","предупредительная":"prʲiduprʲidʲˈitʲiɭʲnʌja","над":"nʌd","без":"bʲis","больше":"bˈoɭʲʃy"}
gc("g.alert","521-й, я Янтарь. Тревога! Неопознанный самолёт над Балтикой, идёт к границе ГДР. Запуск и вылет немедленно.","521, this is Yantar. Alert! Unidentified aircraft over the Baltic, heading for the East German border. Start and take off at once.",I,maxAge=30)
cmd("c.identify","521-й, цель перед вами. Сблизиться и опознать.","521, target ahead of you. Close in and identify.")
pil("p.int.identified","Гранит, цель опознал: SR-71, американский. Правый двигатель не работает.","Granit, target identified: SR-71, American. Right engine dead.")
cmd("c.signal","521-й, подать сигнал «следуй за мной». Вызвать на аварийной частоте.","521, signal \"follow me\". Call it on the emergency frequency.")
# spoken in English with a Russian accent, given as Russian sounds (chosen by the user from four versions); the Russian text is for the subtitle
a("p.int.call","pilot","radio","Американский самолёт, вы в воздушном пространстве ГДР. Следуйте за мной и совершите посадку.","American aircraft, you are in East German airspace. Follow me and land.","[[ɛmˈɛrʲikɛn ˈɛjrkraft. jˈu ˈar ˈin ˈiist dʒˈɛrmɛn ˈɛjrspɛjs. fˈoɭou mʲˈi. ˈɛnd ɭˈænd.]]")
pil("p.int.silent","Гранит, цель не отвечает, на сигналы не реагирует.","Granit, target does not answer, no reaction to signals.")
cmd("c.warn","521-й, предупредительная очередь. По цели не стрелять.","521, warning burst. Do not fire at the target.")
pil("p.int.burst","Гранит, очередь выполнил. Цель курс не меняет.","Granit, burst fired. Target holds its course.")
cmd("c.back","521-й, отойти на три километра. Ждать команды.","521, fall back to three kilometres. Wait for orders.")
cmd("c.lock","521-й, включить излучение. Захват цели.","521, radar on. Lock the target.")
pil("p.int.lock","Захват есть.","Locked.",maxAge=8)
cmd("c.fire","521-й, цель уничтожить!","521, destroy the target!")
pil("p.int.destroyed","Пуск произвёл. Цель уничтожена.","Missile launched. Target destroyed.")
cmd("c.again","521-й, промах. Повторить пуск.","521, missed. Fire again.")
cmd("c.home","521-й, задание выполнено. Возвращайтесь на аэродром.","521, mission accomplished. Return to the airfield.",maxAge=30)
cmd("c.radarOff","521-й, выключить излучение! Команды не было.","521, radar off! You had no order.",maxAge=8)
# failures (M6.4c). The first two are heard without power as well, like the line at the stand, but sound like the radio: AIR in build_voice.py
gc("g.hurry","521-й, поторопитесь! Цель подходит к границе.","521, hurry! The target is nearing the border.",I,maxAge=30)
gc("g.tooLate","521-й, отбой. Вылет отменяю.","521, stand down. Take-off cancelled.",I,prio=2,maxAge=30)
cmd("c.noOrder","521-й, пуск без команды! Возвращайтесь на аэродром.","521, you launched without an order! Return to the airfield.",prio=2,maxAge=30)
cmd("c.hitTarget","521-й, вы стреляли по цели без команды! Возвращайтесь на аэродром.","521, you fired at the target without an order! Return to the airfield.",prio=2,maxAge=30)
cmd("c.empty","521-й, ракет больше нет. Возвращайтесь на аэродром.","521, no missiles left. Return to the airfield.",prio=2,maxAge=30)
for p in P[first:]:
    if p["id"]=="p.int.call":continue
    p["say"]=p["say"].replace("SR-71","эс-эр семьдесят один").replace(" «",", ").replace("»","")
    for k,v in ST_MISSION.items():p["say"]=re.sub(r"\b"+k+r"(?!\w)","[["+v+"]]",p["say"])
# cockpit voice warnings: the texts of the cockpit data, so that the unit says what it shows
C=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","..","data","aircraft","mig29a-cockpit.json"),encoding="utf-8"))
for x,t in [(q["id"],q["voice"]) for q in C["warnings"] if "voice" in q]+[(k,C["voice"][k]) for k in("seeAekran","test")]:
    a("w."+x,"warning","cockpit",t["ru"],t["en"],t["ru"].replace("ЭКРАН","экран")+".",prio=3,maxAge=4)
d={"about":"M5 radio. One entry = one line: Russian text, English text, what is spoken (say) and its clips. Draft wording, ESTIMATED: not checked by a Russian speaker. Yantar, Granit and 521 are fictional call signs. Clips are made by tools/radio/build_voice.py.",
"speakers":{"pilot":{"ru":"Лётчик","en":"Pilot"},"gc":{"ru":"Янтарь","en":"Ground control"},"command":{"ru":"Гранит","en":"Command post"},"warning":{"ru":"Речевой информатор","en":"Voice warning"}},"phrases":P}
json.dump(d,open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","..","data","radio","phrases.json"),"w",encoding="utf-8"),ensure_ascii=False,indent=1)
print(len(P),sum(p["takes"] for p in P))
