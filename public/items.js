const ITEMS = {
  boots: { name: "Rainbow Hooves", description: "+18% movement speed", color: "#f4a8cc", stat: "speed", multiplier: 1.18 },
  coil: { name: "Starshine Spark", description: "+20% attack speed", color: "#f3ca79", stat: "fireRate", multiplier: 1.2 },
  heart: { name: "Friendship Charm", description: "+25 max health", color: "#ed96b2", stat: "maxHealth", amount: 25 },
  lens: { name: "Moonbeam Lens", description: "+8 weapon damage", color: "#b69df0", stat: "damage", amount: 8 },
  tonic: { name: "Sugarcube Snack", description: "Restore 35 health", color: "#a6d9d3", heal: 35 }
};

if (typeof module !== "undefined") module.exports = { ITEMS };
