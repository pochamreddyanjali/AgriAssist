const Bookmark = require("../models/SchemeBookmark");
const Scheme = require("../models/GovernmentScheme");
const {
  Types
} = require("mongoose");
const {
  publishedFilter,
  publicProjection,
  listOptions,
  schemeHandler,
  schemeId,
  schemeNotFound
} = require("../utils/governmentSchemeQueries");
const owner = req => {
  const id = req.user?._id;
  if (!Types.ObjectId.isValid(id)) throw Error("Missing authenticated identity");
  return new Types.ObjectId(id);
};
async function markBookmarks(req, schemes) {
  if (!schemes.length) return [];
  const rows = await Bookmark.find({
    userId: owner(req),
    schemeId: {
      $in: schemes.map(s => s._id)
    }
  }).select("schemeId").lean();
  const ids = new Set(rows.map(b => String(b.schemeId)));
  return schemes.map(s => ({
    ...s,
    bookmarked: ids.has(String(s._id))
  }));
}
const save = schemeHandler(async (req, res) => {
  const pair = {
    userId: owner(req),
    schemeId: schemeId(req)
  };
  if (!(await Scheme.exists({
    ...publishedFilter,
    _id: pair.schemeId
  }))) return schemeNotFound(res);
  try {
    await Bookmark.updateOne(pair, {
      $setOnInsert: pair
    }, {
      upsert: true
    });
  } catch (e) {
    if (e.code !== 11000) throw e;
    if (!(await Bookmark.exists(pair))) throw Error("Bookmark conflict", {cause:e});
  }
  return res.json({
    success: true,
    bookmarked: true
  });
});
const remove = schemeHandler(async (req, res) => {
  await Bookmark.deleteOne({
    userId: owner(req),
    schemeId: schemeId(req)
  });
  return res.json({
    success: true,
    bookmarked: false
  });
});
const projection = Object.fromEntries(publicProjection.split(" ").map(k => [k, 1]));
const list = schemeHandler(async (req, res) => {
  const {
    page,
    limit,
    skip,
    sort,
    direction,
    filter
  } = listOptions(req.query, false, true);
  const visible = [{
    $unwind: "$scheme"
  }, {
    $replaceRoot: {
      newRoot: {
        $mergeObjects: ["$scheme", {
          savedAt: "$createdAt"
        }]
      }
    }
  }];
  const matching = [...visible, {
    $match: filter
  }];
  const [result] = await Bookmark.aggregate([{
    $match: {
      userId: owner(req)
    }
  }, {
    $lookup: {
      from: Scheme.collection.name,
      let: {
        id: "$schemeId"
      },
      as: "scheme",
      pipeline: [{
        $match: {
          ...publishedFilter,
          $expr: {
            $eq: ["$_id", "$$id"]
          }
        }
      }, {
        $project: projection
      }]
    }
  }, {
    $facet: {
      schemes: [...matching, {
        $sort: {
          [sort]: direction,
          _id: direction
        }
      }, {
        $skip: skip
      }, {
        $limit: limit
      }],
      matches: [...matching, {
        $count: "n"
      }],
      visible: [{
        $match: {
          "scheme.0": {
            $exists: true
          }
        }
      }, {
        $count: "n"
      }],
      unavailable: [{
        $match: {
          "scheme.0": {
            $exists: false
          }
        }
      }, {
        $limit: 1
      }, {
        $count: "n"
      }]
    }
  }]);
  const total = result.matches[0]?.n || 0;
  return res.json({
    success: true,
    schemes: result.schemes.map(s => ({
      ...s,
      bookmarked: true
    })),
    visibleTotal: result.visible[0]?.n || 0,
    hasUnavailable: !!result.unavailable.length,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1
    }
  });
});
module.exports = {
  list,
  save,
  remove,
  markBookmarks
};
