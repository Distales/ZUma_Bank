-- Run against a migrated database. The teaching tables are temporary.
BEGIN;

CREATE TEMP TABLE demo_members (id integer PRIMARY KEY, name text NOT NULL);
CREATE TEMP TABLE demo_roles (id integer PRIMARY KEY, name text NOT NULL);
CREATE TEMP TABLE demo_memberships (
  member_id integer REFERENCES demo_members(id),
  role_id integer REFERENCES demo_roles(id),
  PRIMARY KEY (member_id, role_id)
);

INSERT INTO demo_members VALUES (1, 'Aliya'), (2, 'Daniyar'), (3, 'Dana');
INSERT INTO demo_roles VALUES (1, 'reader'), (2, 'reviewer');
INSERT INTO demo_memberships VALUES (1, 1), (1, 2), (2, 1);

SELECT m.name AS member, r.name AS role
FROM demo_members m
INNER JOIN demo_memberships g ON g.member_id = m.id
INNER JOIN demo_roles r ON r.id = g.role_id
ORDER BY m.id, r.id;

SELECT u.id, COUNT(a.id) AS accounts, COALESCE(SUM(a.balance_minor), 0) AS total_minor,
       AVG(a.balance_minor) AS average_minor
FROM users u LEFT JOIN accounts a ON a.user_id = u.id
GROUP BY u.id
ORDER BY u.id
LIMIT 5;

ROLLBACK;
