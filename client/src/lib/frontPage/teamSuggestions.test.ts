import { describe, expect, it } from "vitest";
import { isAbout, searchWords } from "./interests";
import { isListed, suggestTeams, teamsFromItems, type Team } from "./teamSuggestions";

const TEAMS: Team[] = [
  { name: "Borussia Dortmund", sport: "Football", country: "Germany", knownAs: "BVB" },
  { name: "Borussia Mönchengladbach", sport: "Football", country: "Germany" },
  { name: "1. FC Köln", sport: "Football", country: "Germany" },
  { name: "Boston Bruins", sport: "Ice hockey", country: "United States" },
  { name: "Manchester United F.C.", sport: "Football", country: "England", knownAs: "The Red Devils" },
];
const names = (text: string, most?: number) => suggestTeams(TEAMS, text, most).map((s) => s.name);

describe("suggestTeams (what the Teams field offers as a reader types)", () => {
  it("finds a team by the start of any word of its name, whatever the case or accents", () => {
    expect(names("dort")).toEqual(["Borussia Dortmund"]);
    expect(names("KOLN")).toEqual(["1. FC Köln"]);
  });

  it("needs two letters before it offers anything", () => {
    expect(names("b")).toEqual([]);
    expect(names("  ")).toEqual([]);
  });

  it("matches every word typed, each against the start of a word of the name", () => {
    expect(names("man u")).toEqual(["Manchester United F.C."]);
    expect(names("bor mon")).toEqual(["Borussia Mönchengladbach"]);
  });

  it("finds a team by what it is also known as", () => {
    expect(names("bvb")).toEqual(["Borussia Dortmund"]);
    expect(names("red dev")).toEqual(["Manchester United F.C."]);
  });

  it("puts names that start with what was typed first, and offers six at most", () => {
    expect(names("bo")).toEqual(["Borussia Dortmund", "Borussia Mönchengladbach", "Boston Bruins"]);
    expect(names("f")).toEqual([]);
    expect(names("fc")).toEqual(["1. FC Köln", "Manchester United F.C."]);
    expect(names("bo", 2)).toEqual(["Borussia Dortmund", "Borussia Mönchengladbach"]);
    const many = Array.from({ length: 9 }, (_, i) => ({ name: `Rovers ${i + 1}` }));
    expect(suggestTeams(many, "rov")).toHaveLength(6);
    expect(suggestTeams([{ name: "Real United" }, { name: "United City" }], "uni").map((s) => s.name)).toEqual([
      "United City",
      "Real United",
    ]);
  });

  it("tells namesakes apart with a line: the sport and the country", () => {
    expect(suggestTeams(TEAMS, "boston")).toEqual([{ name: "Boston Bruins", line: "Ice hockey · United States" }]);
    expect(suggestTeams([{ name: "Rovers", sport: "Football" }, { name: "Rovers Town" }], "rov")).toEqual([
      { name: "Rovers", line: "Football" },
      { name: "Rovers Town" },
    ]);
  });
});

describe("a picked team is added by the name people write", () => {
  const added = (name: string) => {
    const [s] = suggestTeams([{ name }], name.replace(/\./g, ""));
    return s.adds ?? s.name;
  };

  it("drops the encyclopedia's trailing F.C., which no post carries", () => {
    expect(added("Manchester United F.C.")).toBe("Manchester United");
    expect(added("Sunderland A.F.C.")).toBe("Sunderland");
    // What the paper's own search makes of each (lib/frontPage/interests): the proof it matters.
    const post = { content: "Manchester United were lucky again tonight", tags: [] };
    expect(isAbout(post, searchWords("Manchester United F.C."))).toBe(false);
    expect(isAbout(post, searchWords(added("Manchester United F.C.")))).toBe(true);
  });

  it("closes up a dotted abbreviation elsewhere in the name, and leaves the rest alone", () => {
    expect(added("D.C. United")).toBe("DC United");
    expect(added("F.C. Lorient")).toBe("FC Lorient");
    expect(added("Bologna F.C. 1909")).toBe("Bologna FC 1909");
    expect(isAbout({ content: "DC United sign a striker", tags: [] }, searchWords(added("D.C. United")))).toBe(true);
    // Not abbreviations of this kind, or already how people write them.
    expect(added("St. Louis City SC")).toBe("St. Louis City SC");
    expect(added("Toronto FC")).toBe("Toronto FC");
    expect(added("Los Angeles Lakers")).toBe("Los Angeles Lakers");
    expect(suggestTeams([{ name: "Toronto FC" }], "tor")).toEqual([{ name: "Toronto FC" }]);
  });

  it("where the list says what people call the team, that is what is added, as the list writes it", () => {
    const teams: Team[] = [
      { name: "Olympique Lyonnais", commonName: "Lyon" },
      { name: "R.C. Lens", commonName: "RC Lens" },
      { name: "Juventus FC", commonName: "Juventus FC" },
    ];
    expect(suggestTeams(teams, "olympique")).toEqual([{ name: "Olympique Lyonnais", adds: "Lyon" }]);
    expect(suggestTeams(teams, "lens")).toEqual([{ name: "R.C. Lens", adds: "RC Lens" }]);
    // Saying the name itself is no different from saying nothing.
    expect(suggestTeams(teams, "juv")).toEqual([{ name: "Juventus FC" }]);
  });

  it("finds a team by the name people use for it", () => {
    const teams: Team[] = [{ name: "Athletic Club", commonName: "Athletic Bilbao" }, { name: "Real Betis Balompié" }];
    expect(suggestTeams(teams, "bilbao")).toEqual([{ name: "Athletic Club", adds: "Athletic Bilbao" }]);
  });
});

describe("isListed (a name the list holds is spelled as the list spells it)", () => {
  const teams: Team[] = [
    { name: "Arsenal F.C.", knownAs: "The Gunners, Gooners" },
    { name: "Olympique Lyonnais", commonName: "Lyon" },
    { name: "1. FC Köln" },
  ];

  it("knows a team by what picking it adds, by its name on the list, and by a name it is also known as", () => {
    expect(isListed(teams, "Arsenal")).toBe(true);
    expect(isListed(teams, "Arsenal F.C.")).toBe(true);
    expect(isListed(teams, "Lyon")).toBe(true);
    expect(isListed(teams, "Olympique Lyonnais")).toBe(true);
    expect(isListed(teams, "The Gunners")).toBe(true);
    expect(isListed(teams, "Gooners")).toBe(true);
  });

  it("reads past case and accents, as the suggestions do", () => {
    expect(isListed(teams, "arsenal")).toBe(true);
    expect(isListed(teams, " 1. fc koln ")).toBe(true);
  });

  it("does not know a misspelling, part of a name, or nothing at all", () => {
    expect(isListed(teams, "Arsenl")).toBe(false);
    expect(isListed(teams, "Olympique")).toBe(false);
    expect(isListed(teams, "")).toBe(false);
    expect(isListed([], "Arsenal")).toBe(false);
  });
});

const AUTHOR = "a".repeat(64);
const STRANGER = "b".repeat(64);
const item = (pubkey: string, tags: string[][]) => ({ pubkey, tags });

describe("teamsFromItems (the Sports Teams list, as teams to offer)", () => {
  it("reads each item's name, sport, country and what it is also known as", () => {
    const items = [
      item(AUTHOR, [
        ["d", "borussia-dortmund-football-germany"],
        ["name", "Borussia Dortmund"],
        ["sport", "Football"],
        ["country", "Germany"],
        ["known-as", "BVB"],
      ]),
      item(AUTHOR, [["name", "Rovers"]]),
    ];
    expect(teamsFromItems(items, AUTHOR)).toEqual([
      { name: "Borussia Dortmund", sport: "Football", country: "Germany", knownAs: "BVB" },
      { name: "Rovers" },
    ]);
  });

  it("reads the name people use for a team, where the item gives one", () => {
    const items = [
      item(AUTHOR, [
        ["name", "SSC Napoli"],
        ["common-name", "Napoli"],
      ]),
      item(AUTHOR, [
        ["name", "Rovers"],
        ["common-name", " "],
      ]),
    ];
    expect(teamsFromItems(items, AUTHOR)).toEqual([{ name: "SSC Napoli", commonName: "Napoli" }, { name: "Rovers" }]);
  });

  it("keeps only what the list's own author filed, and only what has a name", () => {
    const items = [
      item(STRANGER, [["name", "Fake United"]]),
      item(AUTHOR, [["sport", "Football"]]),
      item(AUTHOR, [["name", "  "]]),
      item(AUTHOR, [["name", "Rovers"]]),
    ];
    expect(teamsFromItems(items, AUTHOR)).toEqual([{ name: "Rovers" }]);
  });
});
