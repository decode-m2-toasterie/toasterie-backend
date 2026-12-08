const {setGlobalOptions} = require("firebase-functions");
const {setUserRole} = require("./setUserRole");
const {onUserCreated} = require("./onUserCreated");
const {listUsers} = require("./listUsers");

setGlobalOptions({maxInstances: 10});

exports.setUserRole = setUserRole;
exports.onUserCreated = onUserCreated;
exports.listUsers = listUsers;
