// Run UAFSupportTest [path/to/monte_carlo.json] from the repository root.
#include "../Game/Game.h"
#include "../Game/EventChain.h"
#include "../GameDatabase/Load.h"
#include <array>
#include <cmath>
#include <iostream>
#include <stdexcept>

namespace {

int activeCard, limitBreak;
#define CHECK(expr) do { if (!(expr)) throw std::runtime_error( \
  std::string(__func__) + " line " + std::to_string(__LINE__) + " card " + \
  std::to_string(activeCard) + " " #expr); } while (false)

bool near(double a, double b) { return std::abs(a - b) < 1e-7; }

const SupportCard& card(int id, int type)
{
  activeCard = 10 * id + limitBreak;
  const auto& result = GameDatabase::AllCards.at(activeCard);
  CHECK(result.filled && result.cardID == activeCard && result.cardType == type);
  return result;
}

CardTrainingEffect effect(const SupportCard& c, const Game& g, int bond)
{
  return c.getCardEffect(g, true, c.cardType, bond, 0, 1, 1);
}

void bondUniques()
{
  // Independent expectations from support_card_unique_effect (101).
  // Bonuses follow speed, stamina, power, guts, wisdom, skill points.
  struct Case {
    int id, type, threshold;
    std::array<int, 6> bonus;
    int friendship = 0, mood = 0, training = 0, unlock = 0;
  };
  const Case cases[] = {
    {30037, 3, 80, {2}},
    {30053, 0, 80, {1,0,0,0,0,1}},
    {30093, 2, 80, {0,0,2}},
    {30101, 0, 100, {}, 20},
    {30114, 2, 80, {0,0,2}},
    {30120, 3, 100, {0,0,0,3}},
    {30130, 3, 80, {0,0,2}},
    {30136, 3, 80, {0,0,0,2}, 0,0,0,2},
    {30138, 2, 100, {0,0,3}},
    {30139, 1, 100, {0,3}},
    {30147, 0, 100, {3}},
    {30152, 4, 80, {0,0,0,0,2}},
    {30153, 3, 100, {0,0,0,3}},
    {30157, 4, 100, {0,0,0,0,2,1}},
    {30161, 0, 100, {1,1,1,1,1,1}},
    {30165, 1, 80, {0,0,0,2}},
    {30167, 0, 80, {}, 0,0,10,2},
    {30168, 0, 80, {2}},
    {30172, 4, 80, {0,0,0,0,2}},
    {30174, 0, 80, {0,0,2}},
    {30177, 3, 80, {0,0,0,2}},
    {30178, 0, 80, {}, 10,15},
    {30179, 4, 80, {0,0,0,0,0,1}, 10},
    {30183, 2, 100, {}, 20},
    {30186, 0, 80, {2}, 0,0,0,2},
    {30195, 2, 80, {0,0,1,0,0,1}},
    {30196, 0, 80, {0,0,0,0,0,2}},
    {30206, 0, 80, {1,0,0,0,0,1}},
  };
  Game g{};
  for (const auto& spec : cases) {
    const auto& c = card(spec.id, spec.type);
    if (limitBreak < spec.unlock) CHECK(c.uniqueEffectType == 0 && c.uniqueEffectParam.empty());
    for (int bond : {spec.threshold - 1, spec.threshold, 100}) {
      const auto actual = effect(c, g, bond);
      const bool active = limitBreak >= spec.unlock && bond >= spec.threshold;
      for (int i = 0; i < 6; ++i)
        CHECK(actual.bonus[i] == c.bonusBasic[i] + (active ? spec.bonus[i] : 0));
      CHECK(near(actual.youQing + 100, (100 + c.youQingBasic) * (1 + (active ? spec.friendship : 0) / 100.0)));
      CHECK(actual.ganJing == c.ganJingBasic + (active ? spec.mood : 0));
      CHECK(actual.xunLian == c.xunLianBasic + (active ? spec.training : 0));
    }
  }
}

double level(std::array<double, 5> values) { return values[limitBreak]; }

void fixedUniques()
{
  // Five maximum levels per card, including the Lv40 unlock boundary.
  const auto& urara = card(30019, 3);
  CHECK(near(urara.youQingBasic, level({15,16,29.8,32,32})));
  CHECK(urara.saiHou == level({1,2,8,10,10}));
  const auto& mcqueen = card(30022, 1);
  CHECK(mcqueen.bonusBasic[1] == (limitBreak >= 2 ? 1 : 0));
  CHECK(mcqueen.initialBonus[1] == (limitBreak >= 2 ? 20 : 0));
  const auto& rice = card(30034, 2);
  CHECK(rice.bonusBasic[1] == 1 && rice.xunLianBasic == level({5,5,5,10,15}));
  const auto& helios = card(30071, 2);
  CHECK(helios.bonusBasic[2] == 1 && helios.initialJiBan == 15);
  const auto& fuji = card(30011, 3);
  CHECK(fuji.initialBonus[3] == 20 && fuji.xunLianBasic == level({10,11,13,15,15}));
  const auto& creek = card(30016, 1);
  CHECK(near(creek.youQingBasic, level({32,33.1,35.3,37.5,37.5})));
  CHECK(creek.deYiLv == level({44,50,56,62,62}));
  const auto& vodka = card(30005, 2);
  CHECK(near(vodka.youQingBasic, level({37.5,39.7,43,45.2,48.5})));
  const double rate = level({80,83.6,88.4,93.2,98});
  Person person;
  person.setCard(vodka.cardID);
  CHECK(near(person.distribution.probabilities()[2], (100 + rate) / (550 + rate)));
  CHECK(card(30023, 1).hintProbIncrease == level({30,33,56,60,60}));
}

void deckUniques()
{
  Game game{};
  std::mt19937_64 rng(41);
  int blue[5]{}, extra[6]{};
  const auto& bourbon = card(30141, 4);
  int ids[] = {301614,301784,301394,301874,bourbon.cardID,301884};
  game.newGame(rng, false, 100101, 5, ids, blue, extra);
  const int opening[] = {22,12,2,12,12}; // Two speed, stamina, guts, wisdom, friend.
  for (int stat = 0; stat < 5; ++stat) {
    int expected = GameDatabase::AllUmas.at(100101).fiveStatusInitial[stat] + opening[stat];
    for (int id : ids) expected += GameDatabase::AllCards.at(id).initialBonus[stat];
    CHECK(game.fiveStatus[stat] == expected);
  }

  const auto& orfevre = card(30187, 3);
  const int bonuses[] = {2,1,0,1,1,1};
  for (int i = 0; i < 6; ++i) {
    CHECK(effect(orfevre, game, 79).bonus[i] == orfevre.bonusBasic[i]);
    CHECK(effect(orfevre, game, 80).bonus[i] == orfevre.bonusBasic[i] + bonuses[i]);
  }
  game.persons[2].setCard(301014);
  CHECK(effect(orfevre, game, 80).bonus[0] == orfevre.bonusBasic[0] + 2);
  const auto& earth = card(30173, 1);
  game.persons[2].setCard(earth.cardID);
  game.persons[3].setCard(301014);
  CHECK(effect(earth, game, 0).xunLian == earth.xunLianBasic + 10); // Four types.
  game.persons[5].setCard(301474);
  CHECK(effect(earth, game, 100).xunLian == earth.xunLianBasic);
}

void ryoka()
{
  for (bool ssr : {true, false}) {
    Game game{};
    std::mt19937_64 rng(4);
    int blue[5]{}, extra[6]{};
    int ids[] = {301614,301784,301394,301874,301724,card(ssr ? 30188 : 10104, 5).cardID};
    game.newGame(rng, false, 100101, 5, ids, blue, extra);
    CHECK(near(game.lianghua_vitalBonus, ssr ? level({1.4,1.45,1.5,1.55,1.6}) : level({1.2,1.23,1.26,1.3,1.3})));
    CHECK(near(game.lianghua_statusBonus, ssr ? level({1.2,1.21,1.23,1.25,1.25}) : level({1.1,1.11,1.13,1.15,1.15})));
    game.persons[5].friendship = 59;
    game.checkLianghuaGuyou();
    CHECK(!game.lianghua_guyouEffective);
    const auto before = game;
    game.persons[5].friendship = 60;
    game.checkLianghuaGuyou();
    game.checkLianghuaGuyou();
    CHECK(game.lianghua_guyouEffective == ssr);
    for (int i = 0; i < 6; ++i) {
      const auto old = before.persons[i].distribution.probabilities();
      const auto now = game.persons[i].distribution.probabilities();
      CHECK(near(now[5] / now[0], (old[5] / old[0]) * (ssr ? 0.5 : 1.0)));
    }
  }
}

void npcTrainingEvents()
{
  std::mt19937_64 rng(43);
  auto train = [&](int slot, int bond, int speed = 100, int cap = 2200, int failure = 0, bool staff = false) {
    Game g{};
    g.isCharmingToStaff = staff;
    g.turn = 25;
    g.maxVital = g.vital = 100;
    g.motivation = 5;
    for (auto& site : g.personDistribution) std::fill_n(site, 5, -1);
    g.personDistribution[TRA_speed][0] = slot;
    g.persons[slot].setNonCard(slot == 6 ? PersonType_lishizhang : PersonType_jizhe);
    g.persons[slot].friendship = bond;
    std::fill_n(g.fiveStatus, 5, speed);
    std::fill_n(g.fiveStatusLimit, 5, cap);
    g.failRate[TRA_speed] = failure;
    CHECK(g.applyTraining(rng, {TRA_speed, XT_none}));
    return g;
  };
  // The first +2 can cross a threshold. Later bond gains cannot change
  // this event's tier, even when the final bond is capped.
  const int cases[][2] = {{37,2},{38,3},{67,3},{68,4},{87,4},{88,5},{99,5}};
  for (auto [bond, gain] : cases) {
    const auto director = train(6, bond);
    CHECK(director.skillPt == gain && director.fiveStatus[0] == 100);
    CHECK(director.persons[6].friendship == std::min(100, bond + 7));
    const auto reporter = train(7, bond);
    CHECK(reporter.skillPt == 0 && reporter.fiveStatus[0] == 100 + gain);
    CHECK(reporter.fiveStatus[1] == 100);
    CHECK(reporter.persons[7].friendship == std::min(100, bond + 9));
  }
  CHECK(train(7, 0, 1199).fiveStatus[0] == 1202);
  CHECK(train(7, 68, 1400, 1400).fiveStatus[0] == 1400);
  CHECK(train(7, 27, 100, 2200, 0, true).persons[7].friendship == 40);
  CHECK(train(6, 36, 100, 2200, 0, true).skillPt == 3);
  for (int slot : {6, 7}) {
    const auto failed = train(slot, 38, 100, 2200, 100);
    CHECK(failed.persons[slot].friendship == 38 && failed.skillPt == 0);
  }
}

void offlineChain()
{
  std::mt19937_64 rng(1);
  Game g{};
  int cards[] = {301784,301734,301614,301874,301724,301884};
  int blue[5]{}, extra[6]{};
  g.newGame(rng, false, 100101, 5, cards, blue, extra);
  g.turn = 3;
  g.events.chainRemaining = {0,0,2,0,0,0};
  g.events.singleRemaining = {};
  g.vital = 50;
  g.motivation = 3;
  const int initial = g.skillPt, bond = g.persons[2].friendship;
  auto next = [&](Game& game) {
    for (int i = 0; i < 100; ++i) {
      Game copy = game;
      if (copy.checkRandomEvents(rng) == Game::Draw::DeckChain) {
        game = copy;
        return;
      }
    }
    throw std::runtime_error("Expected an offline support draw");
  };
  // 30161 stage two, including the actual slot's bond and energy.
  next(g);
  CHECK(g.events.chainRemaining[2] == 1 && g.skillPt == initial + 10);
  CHECK(g.vital == 60 && g.motivation == 4 && g.persons[2].friendship == bond + 5);
  next(g);
  CHECK(g.events.chainRemaining[2] == 0 && g.skillPt == initial + 10);
  // 30147 has only the last stage covered. The first two must not pay it.
  g.persons[2].setCard(301474);
  g.events.chainRemaining[2] = 3;
  next(g);
  next(g);
  const int speed = g.fiveStatus[0], stamina = g.fiveStatus[1];
  next(g);
  CHECK(g.fiveStatus[0] == speed + 10 && g.fiveStatus[1] == stamina + 10);
  CHECK(g.skillPt == initial + 10);
}

void finalReporterEvent()
{
  auto finish = [](int bond) {
    std::mt19937_64 rng(44);
    Game g{};
    g.turn = 77;
    g.isRacing = true;
    g.persons[7].setNonCard(PersonType_jizhe);
    g.persons[7].friendship = bond;
    std::fill_n(g.fiveStatus, 5, 100);
    std::fill_n(g.fiveStatusLimit, 5, 2200);
    g.checkFixedEvents(rng);
    return g;
  };
  const auto baseline = finish(0); // Includes the lowest tier's 5 PT.
  const int cases[][3] = {{39,5,0},{40,10,0},{69,10,0},{70,10,3},{89,10,3},{90,20,5}};
  for (auto [bond, pt, stat] : cases) {
    const auto g = finish(bond);
    CHECK(g.skillPt == baseline.skillPt - 5 + pt);
    for (int i = 0; i < 5; ++i)
      CHECK(g.fiveStatus[i] == baseline.fiveStatus[i] + stat);
  }
}

void trainingLevel()
{
  Game g{};
  for (int id : {30107, 30123}) {
    const auto& c = card(id, id == 30107 ? 0 : 2);
    g.turn = 26;
    g.uaf_trainingColor[c.cardType] = 1;
    const int ranks[] = {19,20,30,40,50};
    for (int i = 0; i < 5; ++i) {
      g.uaf_trainingLevel[1][c.cardType] = ranks[i];
      CHECK(effect(c, g, 0).xunLian == c.xunLianBasic + (i + 1) * 5);
    }
    g.uaf_trainingLevel[1][c.cardType] = 1;
    g.turn = 36;
    CHECK(effect(c, g, 0).xunLian == c.xunLianBasic + 25);
  }
}

void learnedSkills()
{
  Game g{};
  const auto& ramonu = card(30134, 4);
  const auto& tap = card(30166, 3);
  const auto& palmer = card(30154, 0);
  const auto& power = card(30175, 2);
  json packet = {
    {"turn", 45}, {"umaId", 100101}, {"umaStar", 5}, {"vital", 90}, {"maxVital", 100},
    {"motivation", 4}, {"skillPt", 800}, {"zhongMaBlueCount", {0,0,0,0,0}},
    {"cardId", {ramonu.cardID, tap.cardID, palmer.cardID, 301614, 301394, 301724}},
    {"fiveStatus", {700,600,600,400,500}}, {"fiveStatusLimit", {2200,1800,1800,1800,1400}},
    {"persons", std::vector<json>(9, json{{"friendship", 80}})},
    {"personDistribution", std::vector<std::vector<int>>(5, std::vector<int>(5, -1))},
    {"uaf_trainingColor", {1,2,3,2,3}}, {"uaf_trainingLevel", std::vector<int>(15, 25)},
    {"uaf_buffActivated", {2,2,2}}, {"uaf_buffNum", {0,0,0}},
    {"uaf_rankGainIncreased", false}, {"uaf_xiangtanRemain", 2},
    {"uaf_winHistory", std::vector<int>(75, 0)},
  };
  packet["personDistribution"][0][0] = 0;
  g.loadGameFromJson(packet);
  CHECK(g.learnedSkillCounts[0] == -1);
  CHECK(near(g.ptScoreRate, 2.2) && g.getSkillScore() == 800 * 2.2 + 510);
  packet["isQieZhe"] = true;
  packet["uaf_uniqueLevel"] = 5;
  g.loadGameFromJson(packet);
  g.hintPt = 400;
  CHECK(near(g.ptScoreRate, 2.42) && g.getSkillScore() == 1936 + 850);
  EventEffect::Forecast cut{0,0,{},0,0,0,0,7,1.};
  EventEffect again(cut, 0);
  again.apply(g, 0);
  CHECK(near(g.ptScoreRate, 2.42) && g.skillPt == 800);
  again.add.clear();
  again.remove = {7};
  again.apply(g, 0);
  CHECK(near(g.ptScoreRate, 2.2) && g.getSkillScore() == 1760 + 850);
  CHECK(effect(ramonu, g, 80).xunLian == ramonu.xunLianBasic + 20);
  for (int count : {0, 2, 9}) {
    packet["uaf_skillCounts"] = {count, 1, 3};
    g.loadGameFromJson(packet);
    for (int i = 0; i < 2; ++i) {
      CHECK(g.cardEffects[0].xunLian == ramonu.xunLianBasic + 4 * std::min(count, 5));
      CHECK(effect(tap, g, 0).xunLian == tap.xunLianBasic + 5 * std::min(count, 3));
      CHECK(effect(palmer, g, 0).bonus[0] == palmer.bonusBasic[0] + 3);
      CHECK(effect(power, g, 0).bonus[2] == power.bonusBasic[2] + 1);
      if (i == 0) g.xiangtanAndRecalculate(XT_br, false);
    }
    std::mt19937_64 rng(3);
    g.applyTrainingAndNextTurn(rng, {TRA_rest, XT_none});
    CHECK(g.learnedSkillCounts[0] == count);
  }
}

} // namespace

int main(int argc, char** argv)
{
  try {
    loadUmaShowDatabase(argc > 1 ? std::filesystem::u8path(argv[1]) : "assets/data/monte_carlo.json");
    npcTrainingEvents();
    offlineChain();
    finalReporterEvent();
    for (limitBreak = 0; limitBreak <= 4; ++limitBreak) {
      bondUniques();
      fixedUniques();
      deckUniques();
      ryoka();
      trainingLevel();
      learnedSkills();
    }
  } catch (const std::exception& e) {
    std::cerr << "UAF support check failed: " << e.what() << '\n';
    return 1;
  }
  std::cout << "UAF support checks passed at all five limit breaks\n";
}
